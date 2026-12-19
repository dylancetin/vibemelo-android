package com.margelo.nitro.app.vibemeloengine

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import androidx.core.content.ContextCompat
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.Promise
import com.margelo.nitro.core.callAndForget

class HybridDeviceBridge : HybridDeviceBridgeSpec() {
  private val main = Handler(Looper.getMainLooper())
  private var askedOnce = false

  override var onPinch: Callback<(event: PinchEvent) -> Unit>? = null
    set(value) {
      field = value
      ActivityHooks.pinchListener = if (value == null) null else { event -> value.callAndForget(event) }
    }

  override var onActivityStop: Callback<() -> Unit>? = null
    set(value) {
      field = value
      ActivityHooks.stopListener = if (value == null) null else { -> value.callAndForget() }
    }

  override fun setKeepScreenOn(on: Boolean) {
    main.post { ActivityHooks.setKeepScreenOn(on) }
  }

  override fun hasRecordPermission(): Boolean {
    val activity = ActivityHooks.activity ?: return false
    return ContextCompat.checkSelfPermission(activity, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
  }

  override fun requestRecordPermission(): Promise<Boolean> {
    val promise = Promise<Boolean>()
    if (hasRecordPermission()) {
      promise.resolve(true)
      return promise
    }
    main.post {
      askedOnce = true
      ActivityHooks.requestRecordPermission { granted -> promise.resolve(granted) }
    }
    return promise
  }

  override fun isRecordPermissionBlocked(): Boolean {
    val activity = ActivityHooks.activity ?: return false
    if (hasRecordPermission()) return false
    // After a denial, Android stops showing the rationale flag once "don't ask again" applies (or the dialog was
    // dismissed twice on Android 11+), so a denial without a rationale means the dialog won't come up again.
    return askedOnce && !activity.shouldShowRequestPermissionRationale(Manifest.permission.RECORD_AUDIO)
  }

  override fun openAppSettings() {
    val activity = ActivityHooks.activity ?: return
    main.post {
      val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", activity.packageName, null))
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      activity.startActivity(intent)
    }
  }

  override fun debugInputWav(): String? {
    if (!ActivityHooks.isDebuggable) return null
    val activity = ActivityHooks.activity ?: return null
    return activity.intent?.getStringExtra("wav")
  }

  override fun dispose() {
    ActivityHooks.pinchListener = null
    ActivityHooks.stopListener = null
    onPinch = null
    onActivityStop = null
    main.post { ActivityHooks.setKeepScreenOn(false) }
    super.dispose()
  }

  companion object : HybridDeviceBridgeSpec.Companion {
    override fun constructor() = HybridDeviceBridge()
  }
}
