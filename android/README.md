# Lumen Android widget

A home-screen widget: "Ask Lumen", today's messages left, and a **New chat** button that opens
Lumen. Tapping the widget refreshes it; Android also refreshes it every 30 minutes. Plain Java on the
platform APIs, no extra libraries.

## Set up on the phone
1. Install the APK and open **Lumen**.
2. In Lumen go to **Settings > Developers**, create a key, and paste it with your server and app
   addresses (https for a real server). **Save and connect** checks the key.
3. Long-press the home screen, **Widgets**, add **Lumen**.

The key stays in the app's private storage and is excluded from backups and device transfer.
From the Android emulator, `10.0.2.2` reaches a Lumen dev server on the same PC (plain http is
allowed only for that address and localhost).

## Build
Android Studio: open this `android` folder. Command line (as built on 2026-11-28):
JDK 21, Gradle 8.10.2, Android Gradle Plugin 8.7.3, SDK platform 35, build-tools 35.0.0.

```
set JAVA_HOME=C:\Users\<you>\android-tools\jdk-21.0.13.1+2
gradle assembleDebug lintDebug
```
`local.properties` points `sdk.dir` at the SDK. Output: `app/build/outputs/apk/debug/app-debug.apk`.

On this PC (Smart App Control on) two workarounds were needed: the SDK packages were unpacked from
Google's repository by hand, because the new `sdkmanager` runs an unsigned Java runtime that is blocked;
and Java needs a temp folder without spaces for its local sockets:
`-Djdk.net.unixdomain.tmpdir=C:\Users\Public\lumen-jtmp -Djava.io.tmpdir=C:\Users\Public\lumen-jtmp`
(in `GRADLE_OPTS` and `JAVA_TOOL_OPTIONS`).

The APK builds and passes lint (2 notes: `allowBackup` is kept for Android 8-11, and the adaptive icon
must stay in `mipmap-anydpi-v26`). It has not been run on a phone or emulator yet.
