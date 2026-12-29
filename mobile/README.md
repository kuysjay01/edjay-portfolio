# Fanyawan & Davi Fam mobile wrapper

This Capacitor project packages the existing family web app for Android. It keeps the same Supabase-backed login and family pages; it is not a full native UI rewrite. iPhone users install the website as a PWA from Safari.

## Local setup

Install Node.js 22 or newer and the Android platform tools:

- Android: Android Studio, Android SDK, and JDK 21.

From this directory:

```shell
npm ci
npm run android:sync
```

`npm run prepare:web` copies only the app's public web files into the generated `www` directory, starts the native app at the login page, and omits the browser-only PWA install panel.

## Android releases

The `Build mobile app previews` workflow produces a debug-signed Android APK for testing. It is not the public release.

The `Release Android APK` workflow signs an APK and publishes it as a permanent GitHub Release when a `v*` tag is pushed. It uses these repository Actions secrets:

- `ANDROID_KEYSTORE_BASE64`: base64-encoded release keystore file.
- `ANDROID_KEYSTORE_PASSWORD`: keystore password.
- `ANDROID_KEY_ALIAS`: signing key alias.
- `ANDROID_KEY_PASSWORD`: signing key password.

Create and safeguard the keystore once; losing it prevents signing updates that Android accepts over an installed copy:

```powershell
keytool -genkeypair -v -keystore fanyawan-davi-release.jks -alias fanyawan-davi-fam -keyalg RSA -keysize 2048 -validity 10000
[Convert]::ToBase64String([IO.File]::ReadAllBytes((Resolve-Path .\fanyawan-davi-release.jks))) | Set-Clipboard
```

In the repository, open **Settings → Secrets and variables → Actions** and add the four secrets above. Paste the clipboard contents into `ANDROID_KEYSTORE_BASE64`, and enter the passwords and alias as their matching secrets. Never commit the keystore or put its contents in chat.

After adding the secrets, create and push a version tag, for example:

```shell
git tag v1.0.0
git push origin v1.0.0
```

The public latest APK URL will be `https://github.com/kuysjay01/edjay-portfolio/releases/latest/download/Fanyawan-Davi-Fam.apk`. Releases remain available until the release or repository is deleted.

## iPhone installation

The web app remains a PWA for free Safari installation. On iPhone or iPad, open the login page in Safari, tap **Share → Add to Home Screen → Add**. The manifest and touch icons are served by the website; Apple Developer or App Store enrollment is not needed. iOS native builds, TestFlight, and App Store distribution are intentionally not part of this setup.
