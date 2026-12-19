package com.margelo.nitro.app.vibemeloengine

import android.Manifest
import android.content.pm.ApplicationInfo
import android.view.MotionEvent
import android.view.ScaleGestureDetector
import android.view.Window
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.view.WindowCompat
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner
import com.margelo.nitroui.runtime.NitroActivity
import java.lang.ref.WeakReference

/**
 * Per-Activity setup that the Nitro side can't do itself: registers the RECORD_AUDIO request launcher and feeds the
 * window's touches to a ScaleGestureDetector so JavaScript gets pinch events. Runs on the main thread.
 */
object ActivityHooks : com.margelo.nitroui.runtime.NitroActivityInitializer {
  private var activityRef: WeakReference<NitroActivity>? = null
  private var launcher: ActivityResultLauncher<String>? = null
  private val pendingPermission = ArrayList<(Boolean) -> Unit>()

  /** Receives pinch events (main thread). Set by HybridDeviceBridge. */
  @Volatile var pinchListener: ((PinchEvent) -> Unit)? = null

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
    launcher = activity.registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
      val callbacks = ArrayList(pendingPermission)
      pendingPermission.clear()
      for (callback in callbacks) callback(granted)
    }
    activity.lifecycle.addObserver(object : DefaultLifecycleObserver {
      override fun onDestroy(owner: LifecycleOwner) {
        if (activityRef?.get() === activity) launcher = null
      }
    })
    installPinchDetector(activity)
  }

  /** Main thread only. */
  fun requestRecordPermission(onResult: (Boolean) -> Unit) {
    val current = launcher
    if (current == null) {
      onResult(false)
      return
    }
    pendingPermission.add(onResult)
    if (pendingPermission.size == 1) current.launch(Manifest.permission.RECORD_AUDIO)
  }

  private fun installPinchDetector(activity: NitroActivity) {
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
    }
  }
}
