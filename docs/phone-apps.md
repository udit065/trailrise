# Trailrise phone apps

The phone apps are the web app wrapped with Capacitor. They include a 9 pm reminder and three home screen widgets.

## Install the Android app (APK)

1. Download `trailrise-debug.apk` (from `out/`, or the `trailrise-debug-apk` artifact of the Android workflow).
2. Copy it to the phone, open it in the Files app and allow "install unknown apps" when asked.
3. Tap Install, then open Trailrise.

This is a debug build, so Android shows it as coming from outside the store. A store release needs a signing key, which is not set up yet.

Reminder: allow notifications when the app asks, or turn them on later in Settings > Evening reminder.

## Widgets

Long-press the home screen, tap Widgets, and pick Trailrise: Today, Sunrise or Trail. Each one resizes. Tapping a widget opens the app.

## Build for iPhone

The iPhone project is written but has not been compiled. It was made on a Windows machine with no Mac.

- `ios/project.yml` is an XcodeGen spec. It defines the App target and the widget extension (`TrailriseWidgets`), joined by the App Group `group.com.trailrise.app`.
- `.github/workflows/ios.yml` builds for the simulator without signing when files in `ios/` change.

To build on a Mac: run `npm ci`, `npx cap sync ios`, then `cd ios && xcodegen generate`, then open `App.xcodeproj` in Xcode.

Apple requires, for a phone or the App Store:
- an Apple Developer account (paid),
- a signing team set in Xcode (both the App and `TrailriseWidgets` targets),
- a bundle ID `com.trailrise.app` and `com.trailrise.app.widgets` registered to that team.

## Change the server address

`web/config.js` holds the address the phone app uses. The website always uses the server it was opened from.

- The full `https://` address of the server (now `https://trailrise.onrender.com`): the app has accounts (sign up and sign in). Goals kept on the phone move into the account at sign up.
- Empty: the phone app keeps everything on the phone. There is no sign-in.

After changing it, run `npx cap sync` and rebuild the app.

## Rebuild the APK

You need Node.js 24 or newer.

```
npm ci
npx cap sync android
cd android && ./gradlew assembleDebug
```

The APK is at `android/app/build/outputs/apk/debug/app-debug.apk`.

On a Windows machine with a long project path, Gradle can fail. Map a short drive letter first (`subst T: "<project folder>"`), then run the Gradle command from `T:\android`.
