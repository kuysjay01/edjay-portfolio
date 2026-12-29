# Fanyawan & Davi Fam mobile wrapper

This Capacitor project packages the existing family web app for Android and iOS. It keeps the same Supabase-backed login and family pages; it is not a full native UI rewrite.

## Local setup

Install Node.js 22 or newer and the platform tools:

- Android: Android Studio, Android SDK, and JDK 21.
- iOS: macOS with Xcode and its command-line tools.

From this directory:

```shell
npm ci
npm run android:sync
```

For iOS, use macOS and run:

```shell
npm run ios:sync
```

`npm run prepare:web` copies only the app's public web files into the generated `www` directory, starts the native app at the login page, and omits the browser-only PWA install panel.

## Preview builds and store releases

The `Build mobile app previews` workflow produces a debug-signed Android APK and an unsigned iOS Simulator build. These are for testing, not store submission or public release.

Android distribution needs a stable release keystore and a signed APK or AAB. iOS distribution needs an Apple signing certificate, provisioning profile, and App Store Connect setup. Do not commit signing files or secrets. iOS installs must be delivered through TestFlight or the App Store; an IPA cannot be installed directly from the login webpage.

The login page should link to the Android release and iOS store listing only after those signed releases exist.
