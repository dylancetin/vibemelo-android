package com.margelo.nitro.app.vibemeloengine

import android.Manifest
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.util.Log
import android.view.MotionEvent
import android.view.ScaleGestureDetector
import android.view.Window
import android.view.WindowManager
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.core.view.WindowCompat
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import com.margelo.nitroui.runtime.NitroActivity
import java.lang.ref.WeakReference

/**
 * Per-Activity setup that the Nitro side can't do itself: registers the RECORD_AUDIO request launcher, feeds the
 * window's touches to a ScaleGestureDetector so JavaScript gets pinch events, reports the Activity stopping and keeps
 * the screen on when asked. Everything here runs on the main thread.
 */
object ActivityHooks : com.margelo.nitroui.runtime.NitroActivityInitializer {
  private var activityRef: WeakReference<NitroActivity>? = null
  private var launcher: ActivityResultLauncher<String>? = null
  private val pendingPermission = ArrayList<(Boolean) -> Unit>()
  /** The Activity that launched the pending permission request, and whether it has paused since (dialog shown). */
  private var requestOwner: WeakReference<NitroActivity>? = null
  private var ownerPausedSinceRequest = false
  private var keepScreenOn = false

  /** Receives pinch events (main thread). Set by HybridDeviceBridge. */
  @Volatile var pinchListener: ((PinchEvent) -> Unit)? = null

  /** Called when the current Activity stops for a reason other than a configuration change (main thread). */
  @Volatile var stopListener: (() -> Unit)? = null

  val activity: NitroActivity? get() = activityRef?.get()

  val isDebuggable: Boolean
    get() {
      val a = activity ?: return false
      return (a.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0
    }

  override fun onCreate(activity: NitroActivity) {
    activityRef = WeakReference(activity)
    // The app is always dark; edge-to-edge would otherwise pick dark bar icons when the system theme is light.
    WindowCompat.getInsetsController(activity.window, activity.window.decorView).apply {
      isAppearanceLightStatusBars = false
      isAppearanceLightNavigationBars = false
    }
    applyKeepScreenOn(activity)
    launcher = activity.registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
      resolvePermission(granted)
    }
    activity.lifecycle.addObserver(object : DefaultLifecycleObserver {
      override fun onResume(owner: LifecycleOwner) = rescuePermission(activity)

      override fun onPause(owner: LifecycleOwner) {
        if (requestOwner?.get() === activity) ownerPausedSinceRequest = true
      }

      override fun onStop(owner: LifecycleOwner) {
        if (activityRef?.get() === activity && !activity.isChangingConfigurations) stopListener?.invoke()
      }

      override fun onDestroy(owner: LifecycleOwner) {
        if (activityRef?.get() === activity) launcher = null
      }
    })
    installWindowCallback(activity)
  }

  /** Main thread only. */
  fun requestRecordPermission(onResult: (Boolean) -> Unit) {
    val current = launcher
    val owner = activity
    if (current == null || owner == null) {
      onResult(false)
      return
    }
    pendingPermission.add(onResult)
    if (pendingPermission.size == 1) {
      requestOwner = WeakReference(owner)
      ownerPausedSinceRequest = false
      current.launch(Manifest.permission.RECORD_AUDIO)
    }
  }

  /** Main thread only. Applied to the current window now and to every window created after a rotation. */
  fun setKeepScreenOn(on: Boolean) {
    keepScreenOn = on
    activity?.let(::applyKeepScreenOn)
  }

  private fun applyKeepScreenOn(activity: NitroActivity) {
    if (keepScreenOn) activity.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    else activity.window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
  }

  private fun resolvePermission(granted: Boolean) {
    val callbacks = ArrayList(pendingPermission)
    pendingPermission.clear()
    requestOwner = null
    for (callback in callbacks) callback(granted)
  }

  /**
   * The permission result is lost when the Activity is recreated while the dialog is up (a rotation): NitroActivity
   * drops the saved state, so the new Activity's result registry doesn't know the request. A result that does arrive
   * is delivered before onResume, so a request still pending once the dialog is gone (a resumed, focused window of
   * another Activity, or of the same one after it paused) will never be answered: answer it with the current state.
   */
  private fun rescuePermission(activity: NitroActivity) {
    if (pendingPermission.isEmpty()) return
    if (activityRef?.get() !== activity) return
    if (!activity.lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED) || !activity.hasWindowFocus()) return
    val owner = requestOwner?.get()
    if (owner === activity && !ownerPausedSinceRequest) return
    val granted = ContextCompat.checkSelfPermission(activity, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
    Log.i("VibeMelo", "microphone permission result was lost; answering from the current state (granted=$granted)")
    resolvePermission(granted)
  }

  private fun installWindowCallback(activity: NitroActivity) {
    val density = activity.resources.displayMetrics.density
    var active = false
    val detector = ScaleGestureDetector(activity, object : ScaleGestureDetector.SimpleOnScaleGestureListener() {
      private fun emit(phase: Double, detector: ScaleGestureDetector) {
        val listener = pinchListener ?: return
        val px = detector.previousSpanX
        val py = detector.previousSpanY
        val sx = if (phase == 1.0 && px > 1f) (detector.currentSpanX / px).toDouble() else 1.0
        val sy = if (phase == 1.0 && py > 1f) (detector.currentSpanY / py).toDouble() else 1.0
        listener(PinchEvent(phase, sx, sy, (detector.focusX / density).toDouble(), (detector.focusY / density).toDouble()))
      }

      override fun onScaleBegin(detector: ScaleGestureDetector): Boolean {
        active = true
        emit(0.0, detector)
        return true
      }

      override fun onScale(detector: ScaleGestureDetector): Boolean {
        emit(1.0, detector)
        return true
      }

      override fun onScaleEnd(detector: ScaleGestureDetector) {
        active = false
        emit(2.0, detector)
      }
    })
    // No quick-scale (double tap and drag): it would fight the one-finger scroll.
    detector.isQuickScaleEnabled = false
    val window = activity.window
    val inner: Window.Callback = window.callback
    window.callback = object : Window.Callback by inner {
      override fun dispatchTouchEvent(event: MotionEvent?): Boolean {
        if (event != null && pinchListener != null) detector.onTouchEvent(event)
        else if (active && event != null) detector.onTouchEvent(event)
        return inner.dispatchTouchEvent(event)
      }

      override fun onWindowFocusChanged(hasFocus: Boolean) {
        inner.onWindowFocusChanged(hasFocus)
        // onResume can come before the window has focus (or while the dialog of a recreated Activity is still up).
        if (hasFocus) rescuePermission(activity)
      }
    }
  }
}
