plugins {
  id("com.android.application")
  id("org.jetbrains.kotlin.android")
  id("com.margelo.nitroui")
}

// CI passes -PversionName=1.2.3 -PversionCode=10203 (derived from the tag). Local builds get a dev version.
val appVersionName = providers.gradleProperty("versionName").getOrElse("0.0.0-dev")
val appVersionCode = providers.gradleProperty("versionCode").getOrElse("1").toInt()

// Release signing comes from the environment (CI decodes the keystore secret into a file). Without it a local
// release build is left unsigned; -PrequireReleaseSigning=true (set in CI) turns that into an error.
val releaseKeystore = System.getenv("ANDROID_KEYSTORE_FILE")?.takeIf { it.isNotBlank() }
val requireReleaseSigning = providers.gradleProperty("requireReleaseSigning").getOrElse("false").toBoolean()
if (requireReleaseSigning) {
  val missing = listOf("ANDROID_KEYSTORE_FILE", "ANDROID_KEYSTORE_PASSWORD", "ANDROID_KEY_ALIAS", "ANDROID_KEY_PASSWORD")
    .filter { System.getenv(it).isNullOrBlank() }
  check(missing.isEmpty()) { "Release signing required but not configured; missing: ${missing.joinToString()}" }
}

android {
  namespace = "io.github.dylancetin.vibemelo"
  compileSdk = 36
  ndkVersion = "29.0.14206865"
  defaultConfig {
    applicationId = "io.github.dylancetin.vibemelo"
    minSdk = 26
    targetSdk = 36
    versionCode = appVersionCode
    versionName = appVersionName
  }
  signingConfigs {
    getByName("debug") {
      storeFile = file("debug.keystore")
      storePassword = "android"
      keyAlias = "androiddebugkey"
      keyPassword = "android"
    }
    if (releaseKeystore != null) {
      create("release") {
        storeFile = file(releaseKeystore)
        storeType = "PKCS12"
        storePassword = System.getenv("ANDROID_KEYSTORE_PASSWORD")
        keyAlias = System.getenv("ANDROID_KEY_ALIAS")
        keyPassword = System.getenv("ANDROID_KEY_PASSWORD")
      }
    }
  }
  buildTypes {
    getByName("debug") {
      // Installs next to the release app (own id and label), so a debug build never blocks Obtainium's updates.
      applicationIdSuffix = ".debug"
      signingConfig = signingConfigs.getByName("debug")
    }
    getByName("release") {
      isMinifyEnabled = true
      isShrinkResources = true
      proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
      signingConfig = if (releaseKeystore != null) signingConfigs.getByName("release") else null
    }
  }
  dependenciesInfo {
    // Obtainium / F-Droid style distribution: no Play dependency metadata blob in the APK.
    includeInApk = false
    includeInBundle = false
  }
}

dependencies {
  val runtime = project(":runtime")
  implementation(runtime)
}
