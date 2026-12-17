# Release guide

## 1. Backend and Maps configuration

Before building a release:

```properties
# couriertrack/gradle.properties (optional overrides; defaults work out of the box)
# Default base URL is the hosted HTTPS backend: https://rider-garage-anon-s-projects4.vercel.app/
# COURIERTRACK_API_BASE_URL=https://your-other-backend.example/
# Debug-only local/LAN default override (default is also https://rider-garage-anon-s-projects4.vercel.app/)
# COURIERTRACK_DEBUG_API_BASE_URL=http://192.168.1.20:8787/
MAPS_API_KEY=<restricted Google Maps Android API key>   # optional
```

- Both debug and release default to `https://rider-garage-anon-s-projects4.vercel.app/` (the hosted Vercel +
  Firebase RTDB backend, see `docs/DEPLOYMENT.md`), so a release APK works with no local server.
- The release build **refuses to start** if the base URL is not `https://` (the check runs in
  `ApiConfig.resolveBaseUrl` at network module initialization). Override with an HTTPS URL only if
  using a different production server; debug builds can point at a local/LAN backend for development.
- Restrict the Maps SDK key in Google Cloud Console to the release package name
  `com.couriertrack.app` and the SHA-1 of the release signing certificate. The debug variant uses
  applicationId suffix `.debug` (`com.couriertrack.app.debug`).
- Release builds add no HTTP logging interceptor. Only debug builds log `BASIC` request lines.

## 2. Release signing

`app/build.gradle.kts` reads `couriertrack/keystore.properties` when present (both files are
git-ignored):

```properties
storeFile=C:/keys/couriertrack-release.jks
storePassword=********
keyAlias=couriertrack
keyPassword=********
```

Create a keystore once (validity 25+ years):

```powershell
keytool -genkeypair -v -keystore C:\keys\couriertrack-release.jks `
  -alias couriertrack -keyalg RSA -keysize 4096 -validity 10000 `
  -storepass <storePassword> -keypass <keyPassword> `
  -dname "CN=CourierTrack, OU=Mobile, O=CourierTrack, L=Athens, C=GR"
```

Then build:

```powershell
.\gradlew.bat :app:assembleRelease --console=plain
```

- With `keystore.properties` present the release APK is signed and written to
  `app/build/outputs/apk/release/app-release.apk`.
- Without it, Gradle produces `app-release-unsigned.apk` (useful only to verify compilation/R8).
- Verify the signature before distribution:

```powershell
& "$env:ANDROID_HOME\build-tools\35.0.0\apksigner.bat" verify --verbose --print-certs `
  app\build\outputs\apk\release\app-release.apk
```

The release build enables `isMinifyEnabled = true` and `isShrinkResources = true` with
`proguard-rules.pro` (Gson `@SerializedName`, Retrofit, OkHttp, Room and Hilt rules).

For Play Store delivery add `:app:bundleRelease` (AAB). The bundle task shares the same signing
config; an upload key / Play App Signing setup is recommended.

## 3. Release checklist

- [ ] Confirm the backend contract for `POST /api/tracking/location` explicit rejection semantics
      and session-end idempotency (410 / 404 handling); the hosted Vercel backend is live at
      `https://rider-garage-anon-s-projects4.vercel.app/` (`GET /health`).
- [ ] Replace or harden provisional App ID pairing (`POST /api/auth/pair`): an App ID alone is a
      weak credential; production needs a stronger device/account binding (e.g. one-time code
      issued in the Rider Garage profile, device approval/attestation). Confirm the Firebase
      lookup source and RTDB security rules.
- [ ] Validate the Wolt/eFood package ids in `tracking/.../auto/WorkAppPackages.kt` against the
      real installed courier apps in each market, and validate auto start/stop behaviour on a
      physical device (notification listener, usage access, OEM battery policies, Android 12+
      foreground-service background start restrictions; the boot/package-replaced receiver
      re-arms the standby service after reboot/update).
- [ ] Review the automatic-tracking privacy disclosures (consent text, Play Console prominent
      disclosure and location background/foreground service declarations) for the `PACKAGE_USAGE_STATS`
      and notification-listener access.
- [ ] Restrict `MAPS_API_KEY` to the release package + signing SHA-1 (or leave empty to disable
      live map tiles).
- [ ] Run `:common:test :network:testDebugUnitTest :tracking:testDebugUnitTest :data:testDebugUnitTest` and `:app:lintDebug`.
- [ ] Bump `versionCode` / `versionName` in `app/build.gradle.kts`.
- [ ] Run the physical-device checklist in `docs/TESTING.md` on a release-signed APK.
- [ ] Keep `keystore.properties`, `*.jks` / `*.keystore` out of version control (already ignored).

## 4. Privacy / compliance notes

- Manual tracking starts only after explicit consent and runtime permission grants and always shows
  a foreground notification with elapsed time and a stop action. App-ID linked profiles use
  automatic work-triggered tracking: the standby foreground service shows a persistent
  notification (no location collected until work is detected), the active notification has no
  manual stop action, and tracking ends automatically after an idle grace window; auto-tracking
  can be disabled in Settings or by logging out.
- Android 14+ foreground service type `location` is declared on both services; Android 13+
  `POST_NOTIFICATIONS` is requested at setup/session start. Auto-tracking also relies on
  user-granted special access: notification access (`BIND_NOTIFICATION_LISTENER_SERVICE`
  listener — presence only, notification content never stored/logged) and usage access
  (`PACKAGE_USAGE_STATS`) for foreground app detection.
- Auto-tracking arms when the app is visible and is re-armed after reboot/app update by
  `AutoTrackingBootReceiver` (Android 12+ restricts background foreground-service starts, so if the
  system refuses the start the service simply arms on the next app open). Work detection uses
  on-device heuristics only; nothing about work detection is sent to the server.
- Tokens are encrypted with a non-exportable Android Keystore key; backups/device transfer are
  disabled.
- Session end is honest: offline ends remain `endPending` / `PENDING_SYNC` until confirmed.
- The privacy policy and terms text in the app are placeholder copy that must be reviewed by the
  product/legal owner before release.
