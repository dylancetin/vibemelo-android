# VibeMelo for Android

A small Android app that records a vocal take and shows its notes. It runs the analysis core of
[VibeMelo](https://github.com/dylancetin/vibemelo), a note-based pitch editor, on the phone:

1. **Record** – tap the big button and sing; tap again to stop. A live meter shows the input level.
2. **Analyse** – the take is split into notes, and its key and tempo are estimated (VibeMelo's C++ core, off the UI thread).
3. **Look** – a piano roll shows each note as a blob on a pitch/time grid with the sung pitch curve drawn over it,
   note names on the left, a time ruler on top, and the detected key and tempo in the header. Drag to scroll,
   pinch to zoom in time, **Play** to hear the take with a moving playhead, **Record again** to replace it.

One take at a time; nothing is saved between launches. Leaving the app while recording ends the take and analyses
what was recorded. The screen stays on while recording and playing. The release app has no network access (no INTERNET permission).
Android 8.0 (API 26) or newer, 64-bit ARM.

## Install with Obtainium

1. Install [Obtainium](https://github.com/ImranR98/Obtainium).
2. *Add App* → paste `https://github.com/dylancetin/vibemelo-android` → *Add*.
3. Install. Obtainium picks up new GitHub Releases from then on.

Each release has one APK, `vibemelo-<version>-arm64-v8a.apk`, signed with the same key every time, so updates install
over the previous version.

## Build locally

Requirements: [Bun](https://bun.sh), JDK 17, Android SDK 36 (platform + build-tools), NDK `29.0.14206865`,
CMake 3.22.1 (from the SDK manager), Python 3. Set `ANDROID_HOME`.

```sh
git clone --recursive https://github.com/dylancetin/vibemelo-android
cd vibemelo-android
bun install                  # also runs `nitro-ui prepare` (generates the native bindings)
cd android
./gradlew :app:assembleDebug -PnitroUIAbis=x86_64   # emulator; use arm64-v8a for a phone
```

Debug builds install as `io.github.dylancetin.vibemelo.debug` ("VibeMelo Debug"), next to the release app, and load
the JavaScript from the dev server: run `bun run start` in the repo root and `adb reverse tcp:8081 tcp:8081` (or use
`bun run android --device <adb-serial>`, which does all of it). If port 8081 is taken, set
`NITRO_DEV_SERVER_URL=http://localhost:<port>` for `bun run start` and launch the app with
`adb shell am start -n io.github.dylancetin.vibemelo.debug/io.github.dylancetin.vibemelo.MainActivity --es NitroUIDevServerURL http://localhost:<port>`.

A release build ships arm64-v8a only (`nitroUIAbis` in `android/gradle.properties`) and bundles the JavaScript:

```sh
cd android && ./gradlew :app:assembleRelease
```

Without signing variables it is left unsigned. To sign, set `ANDROID_KEYSTORE_FILE` (a PKCS12 keystore),
`ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` and `ANDROID_KEY_PASSWORD`. On machines with little RAM add
`-PnativeJobs=4` to cap parallel C++ compiles.

### Analyse a WAV file instead of the microphone (debug builds only)

```sh
app=io.github.dylancetin.vibemelo.debug
adb push take.wav /data/local/tmp/take.wav
adb shell "run-as $app sh -c 'mkdir -p files && cp /data/local/tmp/take.wav files/'"
adb shell am force-stop $app
adb shell am start -n $app/io.github.dylancetin.vibemelo.MainActivity \
  --es wav /data/data/$app/files/take.wav
```

Release builds ignore the extra.

## Cut a release

```sh
git tag v0.1.0 && git push --tags
```

The [Release workflow](.github/workflows/release.yml) builds the arm64-v8a APK, signs it with the keystore from the
repository secrets (`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_PASSWORD`) and the key alias
from the repository variable `ANDROID_KEY_ALIAS`, checks the signing certificate's fingerprint and that the APK asks
for no network access, and publishes a GitHub Release with the APK as its only asset. The build job holds the secrets
with read-only repository access; a separate publish job, which can write releases, gets only the APK. Re-running a
tag's workflow replaces the APK of the existing release (or publishes the draft a failed upload left). `versionName`
is the tag without the `v`; `versionCode` is `major*10000 + minor*100 + patch`, so minor and patch stay below 100, and
versionCode may not pass 2,100,000,000 (Android's limit). Running the workflow by hand (*Actions → Release → Run
workflow*) makes a signed test build and uploads it as a workflow artifact without creating a release.

## How it is put together

- `src/` – the UI in React + TypeScript on [NitroUI](https://nitro-ui.com) native views. The piano roll
  (`src/PianoRoll.tsx`) draws on a GPU canvas with [`nitro-ui-tgfx`](https://www.npmjs.com/package/nitro-ui-tgfx).
- `Modules/VibeMeloEngine/` – a local Nitro module:
  - `VoiceEngine` (C++, `cpp/HybridVoiceEngine.cpp`): AAudio capture and playback of one mono take at the device
    rate, a WAV reader, and the analysis (`vm::analyzeAudio`, `vm::detectKey`, `vm::detectTempo`) returned as a
    Promise. Audio callbacks don't lock or allocate.
  - `DeviceBridge` (Kotlin): the microphone permission, pinch events (NitroUI has no pinch recognizer), and the debug
    WAV path.
  - `android/nitro-ui.cmake` compiles VibeMelo's `Source/Core/**/*.cpp` (plain C++20, no JUCE) from the `vibemelo`
    submodule into the app.
- `vibemelo/` – the VibeMelo repository as a git submodule, used read-only.
- `android/` – the app's Gradle project (application id `io.github.dylancetin.vibemelo`).

Colours come from VibeMelo's own theme (`vibemelo/Source/UI/Theme.h`).
