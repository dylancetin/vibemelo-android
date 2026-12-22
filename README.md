<p align="center">
  <img src="docs/icon.png" alt="" width="96">
</p>

<h1 align="center">VibeMelo for Android</h1>

<p align="center">Sing a melody, then see its notes.</p>

<p align="center">
  <a href="https://github.com/dylancetin/vibemelo-android/releases/latest"><img src="https://img.shields.io/github/v/release/dylancetin/vibemelo-android?label=download&color=36d1bc" alt="Latest release"></a>
  <img src="https://img.shields.io/badge/Android-8.0%2B%20%C2%B7%20arm64-1e222b" alt="Android 8.0 or newer, arm64">
</p>

<p align="center">
  <img src="docs/screenshots/record.png" alt="Record screen: a large red record button under a 0:00.0 timer, with an input level meter below" width="30%">
  &nbsp;
  <img src="docs/screenshots/result.png" alt="Piano roll of a 21-second take, detected as D major at 96 BPM with 30 notes" width="30%">
  &nbsp;
  <img src="docs/screenshots/playing.png" alt="Playback of a 9-second take in G major at 90 BPM: the playhead crosses note blobs with the pitch curve and its vibrato drawn over them" width="30%">
</p>

VibeMelo records a vocal take on your phone and turns it into notes on a piano roll. It runs the analysis core of
[VibeMelo](https://github.com/dylancetin/vibemelo), a note-based pitch editor for the desktop, entirely on the device.

## Features

- **Record** a take of up to 5 minutes with one button and a live level meter.
- **See every note** as a blob on a pitch/time grid, with the pitch you actually sang drawn over it: scoops, drift and
  vibrato included.
- **Get the key and tempo**, estimated from the take.
- **Play it back** with a moving playhead. Drag to scroll, pinch to zoom in time, *Fit* to see the whole take.

The app shows notes; it doesn't edit them. For editing, use desktop
[VibeMelo](https://github.com/dylancetin/vibemelo). It holds one take at a time and saves nothing, so a take is gone
when you record again or close the app.

## Privacy

Your recordings never leave the phone. The release app doesn't have Android's `INTERNET` permission, so it can't go
online, and every release build is checked for that. The microphone is used only while you record; leaving the app ends
the take.

## Install

You need Android 8.0 or newer on a 64-bit ARM phone.

**With [Obtainium](https://github.com/ImranR98/Obtainium)**, which also keeps the app up to date: choose *Add App*,
paste `https://github.com/dylancetin/vibemelo-android`, and install.

**By hand:** download the APK from the [latest release](https://github.com/dylancetin/vibemelo-android/releases/latest)
and open it. Android asks you to allow installs from your browser or file manager the first time.

All releases are signed with the same key, so new versions install over old ones.

## Build from source

You need [Bun](https://bun.sh), JDK 17, Python 3, and the Android SDK with platform 36, build-tools 36.0.0,
NDK `29.0.14206865` and CMake 3.22.1. Set `ANDROID_HOME` to the SDK, and `JAVA_HOME` to the JDK if 17 isn't your default.

```sh
git clone --recursive https://github.com/dylancetin/vibemelo-android
cd vibemelo-android
bun install
bun run android --device <adb-serial>
```

The last command builds, installs and starts the debug app; `adb devices` lists the serials.
If you cloned without `--recursive`, run `git submodule update --init` first.

[docs/development.md](docs/development.md) covers release builds, signing, testing with a WAV file instead of the
microphone, and publishing a release.

## How it works

| Path | What it is |
| --- | --- |
| `src/` | The UI: React and TypeScript on [NitroUI](https://nitro-ui.com) native views. The piano roll draws on a GPU canvas with [`nitro-ui-tgfx`](https://www.npmjs.com/package/nitro-ui-tgfx). |
| `Modules/VibeMeloEngine/` | The native module: recording, playback and analysis in C++ (AAudio), plus a little Kotlin for the microphone permission and pinch gestures. |
| `vibemelo/` | The [VibeMelo](https://github.com/dylancetin/vibemelo) repository as a submodule. Its C++20 core finds the notes, key and tempo. |
| `android/` | The Gradle project. |

---

<sub>The takes in the screenshots are synthesised test recordings of "Ode to Joy" and "Amazing Grace".</sub>
