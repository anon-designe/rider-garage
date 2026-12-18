# Build guide

## Prerequisites

| Tool | Version used | Notes |
| --- | --- | --- |
| JDK | 17 (Eclipse Temurin / Android Studio JBR) | AGP 8.7 requires JDK 17. Set `JAVA_HOME`. |
| Android SDK | Platform 35 (`android-35`), Build-Tools 35.0.0, Platform-Tools | Accepted licenses required. |
| Gradle | 8.9 (wrapper included) | Use `gradlew.bat` / `./gradlew`. |
| Android Studio | Ladybug / Meerkat or newer | Optional; open the `couriertrack/` folder directly. |

Key versions (see `gradle/libs.versions.toml`): AGP 8.7.3, Kotlin 2.0.21, KSP 2.0.21-1.0.28,
Hilt 2.52 + hilt-work 1.2.0, Compose BOM 2024.12.01, Material 3, Navigation Compose 2.8.5,
Retrofit 2.11.0, OkHttp 4.12.0, Gson 2.11.0, Room 2.6.1, DataStore 1.1.1, WorkManager 2.10.0,
Fused Location Provider 21.3.0, Maps Compose 6.4.1 / Play Services Maps 19.0.0, AppCompat 1.7.0,
Coroutines 1.9.0, JUnit 4.13.2.

## Configure the SDK

Create `couriertrack/local.properties` (already git-ignored) or set `ANDROID_HOME`:

```properties
sdk.dir=C\:\\Users\\<you>\\AppData\\Local\\Android\\Sdk
```

On this build machine the SDK is at `D:\AndroidTools\sdk` and JDK 17 at
`D:\AndroidTools\jdk\jdk-17.0.21.1+2`.

## Configure backend and Maps (optional)

A local reference backend is bundled in `couriertrack/backend/` (Node.js 18+, zero npm
dependencies):

```powershell
cd couriertrack\backend
node server.mjs      # http://localhost:8787/ on the PC, http://10.0.2.2:8787/ from the emulator
npm test             # 17 end-to-end smoke checks against a throwaway server instance
```

Base URL defaults by build type (see `network/build.gradle.kts`, validated by
`ApiConfig.resolveBaseUrl`):

- **Debug and Release**: `https://rider-garage-anon-s-projects4.vercel.app/` — the hosted HTTPS CourierTrack backend
  deployed with the Rider Garage website on Vercel (see `docs/DEPLOYMENT.md`). No PC/laptop server
  is needed; the APK works anywhere with internet.
- **Local development only**: start the bundled reference backend (`node server.mjs` in
  `couriertrack/backend/`, URL `http://10.0.2.2:8787/` from the emulator or
  `http://<your-PC-IP>:8787/` from a phone on the same Wi-Fi) and point a debug build at it via
  **Settings → Connection (debug)**, the Login screen's **Debug server: …** link, or build with
  `-PCOURIERTRACK_DEBUG_API_BASE_URL=http://192.168.1.20:8787/`. Debug builds allow plain HTTP only
  for local/LAN hosts (loopback, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `localhost`,
  `*.local`) via `app/src/debug/res/xml/network_security_config.xml` and `ApiConfig`. Release
  builds reject any non-HTTPS URL and never read the debug override.

Optional Gradle properties (`gradle.properties`, `~/.gradle/gradle.properties`, or `-P...`):

```properties
# Optional HTTPS override for both build types (defaults to https://rider-garage-anon-s-projects4.vercel.app/)
COURIERTRACK_API_BASE_URL=https://your-other-backend.example/
# Debug-only local/LAN default override (ignored in release)
COURIERTRACK_DEBUG_API_BASE_URL=http://192.168.1.20:8787/
# Optional — when empty the app shows a branded coordinate preview instead of Google Maps
MAPS_API_KEY=
```

These values are injected at build time (`BuildConfig.API_BASE_URL`, `BuildConfig.MAPS_API_KEY`
and the manifest `com.google.android.geo.API_KEY` meta-data). Rebuild after changing them.

## Commands (from `couriertrack/`)

Windows PowerShell:

```powershell
$env:JAVA_HOME  = "D:\AndroidTools\jdk\jdk-17.0.21.1+2"
$env:ANDROID_HOME = "D:\AndroidTools\sdk"
.\gradlew.bat :app:assembleDebug --console=plain
```

macOS/Linux:

```bash
export JAVA_HOME=/path/to/jdk-17
./gradlew :app:assembleDebug
```

Useful tasks:

| Task | Purpose |
| --- | --- |
| `:app:assembleDebug` | Debug APK → `app/build/outputs/apk/debug/app-debug.apk` (applicationId `com.couriertrack.app.debug`). |
| `:app:assembleRelease` | Minified, resource-shrunk release APK → `app/build/outputs/apk/release/`. Signed only if `keystore.properties` exists (see `docs/RELEASE.md`). |
| `:common:test` | Pure-Kotlin unit tests (validation incl. App ID, geo math, formatters, JWT parsing, backoff/duplicate policies). |
| `:network:testDebugUnitTest` | Base URL HTTPS/local-LAN rules, debug override rewrite, HTTP error mapping, login/pair/start/ack/history parsing, DTO serialization. |
| `:tracking:testDebugUnitTest` | `WorkSignalTracker` work-detection heuristic with an injected clock (foreground freshness, notifications, idle grace, retention, priority, package mapping). |
| `:data:testDebugUnitTest` | `TrackingRepositoryImpl` lifecycle, offline queue ordering, backoff, rejection and pending-end semantics with pure fakes. |
| `:app:lintDebug` | Android Lint (report at `app/build/reports/lint-results-debug.html`). |

Run all JVM tests:

```powershell
.\gradlew.bat :common:test :network:testDebugUnitTest :tracking:testDebugUnitTest :data:testDebugUnitTest --console=plain
```

Build and verify (what was executed for this deliverable):

1. `:app:assembleDebug` — success (both debug and release default to the hosted
   `https://rider-garage-anon-s-projects4.vercel.app/` backend; local dev can override the debug URL).
2. `:common:test :network:testDebugUnitTest :tracking:testDebugUnitTest :data:testDebugUnitTest`
   — 25 + 16 + 14 + 22 tests (77 total), all passing.
3. `cd backend; node smoke-test.mjs` — 17 end-to-end backend smoke checks passing (the bundled
   backend now includes provisional App ID pairing, `POST /api/auth/pair`).
4. `:app:lintDebug` — 0 errors, 67 warnings (66 "newer version available" notices plus one
   `ObsoleteSdkInt` notice for `mipmap-anydpi-v26`, which is kept because AAPT rejects adaptive
   icons placed in the unversioned `mipmap-anydpi` folder).
5. `:app:assembleRelease` — success (R8 + resource shrinking; unsigned without a keystore, see
   `docs/RELEASE.md`).

## Notes

- If the Gradle daemon reports a JDK mismatch, pass `-Dorg.gradle.java.home=<jdk17>` or set
  `org.gradle.java.home` in `~/.gradle/gradle.properties`.
- WorkManager's default initializer is removed from the manifest; `CourierTrackApplication`
  implements `Configuration.Provider` with `HiltWorkerFactory` so `@HiltWorker SyncWorker` receives
  its dependencies.
- AppCompat is present only to use `AppCompatDelegate.setApplicationLocales` for in-app language
  switching with full RTL; the UI itself is Compose Material 3.
