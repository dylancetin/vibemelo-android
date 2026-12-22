# Development

Set up the tools and clone the repository as described in the [README](../README.md#build-from-source).

`bun install` also runs `nitro-ui prepare`, which generates the native bindings. `bun run typecheck` checks the
TypeScript.

## Debug builds

```sh
cd android
./gradlew :app:assembleDebug -PnitroUIAbis=x86_64   # emulator; use arm64-v8a for a phone
```

Debug builds install as `io.github.dylancetin.vibemelo.debug` ("VibeMelo Debug"), next to the release app, and load the
JavaScript from the dev server. Run `bun run start` in the repository root and `adb reverse tcp:8081 tcp:8081`, or use
`bun run android --device <adb-serial>`, which does all of it.

If port 8081 is taken, pick another one:

```sh
NITRO_DEV_SERVER_URL=http://localhost:<port> bun run start
adb reverse tcp:<port> tcp:<port>
adb shell am start -n io.github.dylancetin.vibemelo.debug/io.github.dylancetin.vibemelo.MainActivity \
  --es NitroUIDevServerURL http://localhost:<port>
```

On machines with little RAM, add `-PnativeJobs=4` to any Gradle build to cap parallel C++ compiles.

### Analyse a WAV file instead of the microphone

Debug builds only; release builds ignore the extra.

```sh
app=io.github.dylancetin.vibemelo.debug
adb push take.wav /data/local/tmp/take.wav
adb shell "run-as $app sh -c 'mkdir -p files && cp /data/local/tmp/take.wav files/'"
adb shell am force-stop $app
adb shell am start -n $app/io.github.dylancetin.vibemelo.MainActivity \
  --es wav /data/data/$app/files/take.wav
```

## Release builds

A release build ships arm64-v8a only (`nitroUIAbis` in `android/gradle.properties`) and bundles the JavaScript:

```sh
cd android && ./gradlew :app:assembleRelease
```

Without signing variables the APK is left unsigned. To sign it, set `ANDROID_KEYSTORE_FILE` (a PKCS12 keystore),
`ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` and `ANDROID_KEY_PASSWORD`.

## Publish a release

Push a version tag:

```sh
git tag v1.2.3 && git push origin v1.2.3
```

The [Release workflow](../.github/workflows/release.yml) builds and signs the arm64-v8a APK, checks the signing
certificate's fingerprint and that the APK doesn't ask for network access, and publishes a GitHub Release with
`vibemelo-<version>-arm64-v8a.apk` as its only asset.

- **Configuration:** the repository secrets `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD` and
  `ANDROID_KEY_PASSWORD`, and the repository variable `ANDROID_KEY_ALIAS`. A fork signs with its own key, so it also
  needs its own `EXPECTED_CERT_SHA256_PREFIX` in the workflow.
- **Versions:** `versionName` is the tag without the `v`. `versionCode` is `major*10000 + minor*100 + patch`, so minor
  and patch stay below 100, and `versionCode` may not pass 2,100,000,000 (Android's limit).
- **Isolation:** the build job holds the secrets with read-only repository access. A separate publish job, which can
  write releases, gets only the APK.
- **Re-runs:** re-running a tag's workflow replaces the APK of the existing release, or publishes the draft a failed
  upload left.
- **Test builds:** *Actions → Release → Run workflow* makes a signed build and uploads it as a workflow artifact without
  creating a release.

## The native module

`Modules/VibeMeloEngine/` is a local Nitro module:

- `VoiceEngine` (C++, `cpp/HybridVoiceEngine.cpp`): AAudio capture and playback of one mono take at the device rate, a
  WAV reader, and the analysis (`vm::analyzeAudio`, `vm::detectKey`, `vm::detectTempo`), which runs off the UI thread
  and returns a Promise. Audio callbacks don't lock or allocate.
- `DeviceBridge` (Kotlin): the microphone permission, pinch events (NitroUI has no pinch recognizer), keeping the screen
  on while recording and playing, and the debug WAV path.
- `android/nitro-ui.cmake` compiles VibeMelo's `Source/Core/**/*.cpp` (plain C++20, no JUCE) from the `vibemelo`
  submodule into the app. The submodule is used read-only.

The app's colours come from VibeMelo's own theme (`vibemelo/Source/UI/Theme.h`).
