# CourierTrack — Android courier GPS companion

CourierTrack is a production-structured Android app (Kotlin, Jetpack Compose, Material 3, MVVM +
Clean Architecture) that streams a courier's live GPS location to the CourierTrack backend **only
during an active tracking session**. Couriers linked with their Wolt/eFood **App ID** are tracked
**automatically when Wolt/eFood work is detected and stopped when work ends** — no manual
start/stop; other accounts can still use the explicit manual start/end flow.

> **Provisional backend contract:** the endpoints in this app are based on an assumed contract
> because the production backend API documentation was not supplied with the task. They are
> centralised in `network/` and documented in [`docs/API_CONTRACT.md`](docs/API_CONTRACT.md).
> Nothing in the app claims backend confirmation it did not receive: pending session ends and
> queued points are shown honestly as pending.

## Automatic tracking (zero-touch, no login)

The app links itself **automatically with zero input**: on first launch it sends its stable device
id to `POST /api/auth/auto`, which maps the device to the courier configured as the auto-link
default (the only Rider Garage driver, or `COURIERTRACK_AUTO_COURIER_ID` when several drivers
exist). No email, password or App ID is ever required, and tracking starts/stops by itself with
Wolt/eFood work. The App-ID screen (`POST /api/auth/pair`) and password login remain only as
fallbacks for special setups. See [`docs/API_CONTRACT.md`](docs/API_CONTRACT.md).

- **No manual start/stop** for App-ID profiles. A single sticky foreground service
  (`AutoTrackingService`, type `location`) stays in *standby* (watches signals, does not read
  location) and opens an `/api/tracking/sessions/start` session for `WOLT` or `EFOOD` by itself
  when work is detected. It ends the session (flush queue → `sessions/end`, retrying while offline)
  after no work signal has been seen for a grace window.
- **Work signals** (client-side heuristic; presence/foreground only, notification content is never
  stored or logged):
  - *Foreground*: `UsageStatsManager` (special "Usage access" permission) sees
    `com.wolt.courierapp` or `com.logistics.rider.efood` as the visible app (`PACKAGE_USAGE_STATS`
    declared in the manifest).
  - *Ongoing notification*: a `NotificationListenerService` (special "Notification access"
    permission) sees a Wolt/eFood ongoing / foreground-service notification (courier online / active
    order). Removing it starts the idle grace window.
  - *Notification*: any Wolt/eFood notification counts only while that work app was opened within
    the last 10 minutes or a work window is already open, so unrelated marketing notifications
    cannot start tracking.
  - Foreground freshness 30 s, notification freshness 120 s, idle grace 180 s before the session
    ends automatically, session-start retry every 15 s (e.g. while offline).
- **Setup checklist** on the Dashboard for App-ID profiles guides through precise location + GPS
  enabled, notifications, notification access, usage access and (recommended) battery
  optimization off, with buttons to the right system screens. Auto-tracking arms when the app is
  visible (`MainViewModel`) and is re-armed after reboot/app update by
  `AutoTrackingBootReceiver`; it can be toggled in **Settings → Auto-tracking**, and logout stops
  it and ends an active session.
- **Validating on real devices is required:** package ids may differ per regional Wolt/eFood
  build (update `WorkAppPackages`), and OEM battery managers can delay signals — see
  `docs/TESTING.md`.
- > **Provisional security caveat:** an App ID alone is a weak credential. Anyone who knows a
  > driver's App ID can pair. The pairing endpoint is provisional and needs stronger device/account
  > binding before production use.

## Features

- **Splash → Login → Main** (Dashboard / History / Settings tabs) with a single active tracking
  screen.
- **Login / link**: App ID linking (primary; no password) plus optional email/phone + password
  fallback.
- **Dashboard**: courier name & ID, tracking status, GPS signal quality, internet status, selected
  platform, session duration, last successful transmission, upload queue, today's summary
  (completed sessions, duration, distance) and platform selector (Wolt / eFood / Other) in manual
  mode. App-ID profiles see the auto-tracking status card and setup checklist instead of manual
  start/stop and platform selection.
- **Explicit consent flow** before every session: consent dialog, foreground location permission
  (FINE + COARSE, approximate-only warning), POST_NOTIFICATIONS on Android 13+, GPS-enabled check.
- **START / END SESSION** with foreground service notification showing elapsed time, a *Return to
  app* action and a *Stop tracking* action.
- **Active Tracking**: live coordinates, accuracy, speed, elapsed time, last sync, pending queue,
  Google Map when a Maps API key is configured, otherwise a branded live coordinate preview with
  link to open the device map app.
- **Session History**: paged list, pull-to-refresh, detail dialog, sync status (SYNCED /
  PENDING_SYNC / LOCAL_ONLY), offline cache fallback with a clear "showing cached data" banner.
- **Settings**: language (System / English / العربية with full RTL), theme (System / Light / Dark),
  tracking interval (5–60 s, default 5 s), accuracy threshold (10–500 m, default 100 m), account
  info, logout (blocked while a manual session is active; for App-ID profiles logout stops
  auto-tracking and ends the session), privacy policy, terms, version, battery optimization
  status and guidance, and (App-ID profiles) an **Auto-tracking** section with the linked App ID,
  on/off toggle and standby status. Debug builds also show **Connection (debug)** (on the Login
  screen footer before signing in, and in Settings) to point the app at a local/LAN backend on a
  real phone without rebuilding.
- **Premium design system** in `core/`: light/dark palettes, Material 3 typography, rounded cards,
  buttons, status pills, banners and formatters; English and Arabic strings are complete.

## Tracking engine behaviour

| Concern | Behaviour |
| --- | --- |
| Location source | Fused Location Provider, `PRIORITY_HIGH_ACCURACY`, interval from settings. |
| Foreground service | `LocationTrackingService`, type `location`, `START_STICKY`, wake lock capped at 12 h, `START_NOT_STICKY`-style stop when Android refuses the start. |
| Recovery | If the process dies, a sticky service restarts only when a persisted active session still exists and permissions remain; `CourierTrackApplication` re-schedules sync for queued points / pending end. |
| Validation | Coordinates must be finite and inside valid ranges (and not `0,0`); accuracy must be > 0 and ≤ configured threshold. |
| Duplicate suppression | A fix is skipped when it is < 1.5 m from the last accepted fix **and** 0–60 s newer. |
| Offline queue | Every accepted fix is first written to the Room `pending_locations` table, then transmitted. Failures never lose the fix. |
| Ordering | Queued records are sent strictly in ascending id order, batches of 50. |
| Retry | Retryable failures (network, 5xx, 408/429, auth/unknown) stop the batch to preserve order, mark the record with an incremented retry count and schedule a WorkManager retry. Backoff: 5 s × 2^n capped at 15 minutes; outbound retry is also gated per record by `SyncPolicy.isDue`. |
| Permanent rejection | 4xx validation/business rejections flag the record `rejected = 1` with a reason, keep the row on disk, record a runtime error and let the queue continue. |
| Session end | Stops collection immediately, flushes queued fixes **before** calling `POST /api/tracking/sessions/end` so trailing points are not rejected. If offline or the queue is still in backoff, the session stays `endPending` and a `PENDING_SYNC` cached record is stored; the end is confirmed on retry (or `410`/`SESSION_EXPIRED` is treated as already ended). |
| Single session | Starting a session is refused while any session exists, including a pending-end session. |
| History | Remote page merged with locally unsynced records on page 1, cached in Room; if the backend is unreachable the cache is returned with a warning, or the error is surfaced when the cache is empty. |
| WorkManager | Unique immediate sync, unique retry (tagged) with 10 s exponential backoff, and unique 15-minute periodic sync — all constrained to `NetworkType.CONNECTED` using `HiltWorkerFactory`. |

## Security

- HTTPS-only API base URL in release builds (`ApiConfig.resolveBaseUrl`); HTTP is permitted only in
  **debug** builds and only for local/emulator/LAN development hosts (loopback, `10.0.0.0/8`,
  `172.16.0.0/12`, `192.168.0.0/16`, `localhost`, `*.local`). The debug-only network security config
  allows cleartext for those local backends; release uses the strict config.
- Access and refresh tokens are stored encrypted with an AES-GCM key generated in the Android
  Keystore (`KeystoreCipher` / `SecureTokenStore`); tokens are never written to logs.
- OkHttp `TokenAuthenticator` refreshes on 401, retries the request once and emits a session-expired
  event when refresh fails (the app navigates back to Login).
- HTTP logging exists only in debug builds at `BASIC` level (method/URL/status), never headers,
  passwords or GPS payloads. Release builds add no logging interceptor.
- No passwords or sensitive GPS data are logged. Backup and device transfer are disabled
  (`allowBackup=false`, `data_extraction_rules.xml`).
- Tracking is always visible: a persistent foreground notification is shown while a session is
  active (manual: elapsed time and a stop action; auto: whether the standby service is ready or
  work is detected, no stop action because it stops by itself when work ends); there is no
  background or hidden tracking. Auto-tracking uses only notification presence (content is never
  stored or logged) and foreground-app usage events.

## Project structure

```
couriertrack/
├── app/              Hilt application, MainActivity, manifest, adaptive icon, signing config
├── common/           Pure Kotlin: AppResult/ErrorCode, Validator, GeoMath, Formatters, JwtUtils,
│                     SyncPolicy/GpsPolicy, TimeProvider
├── domain/           Models and repository interfaces (no Android dependencies)
├── network/          Retrofit API (provisional contract), DTOs, tolerant parsers, auth
│                     interceptor/authenticator, HTTPS base URL validation
├── database/         Room database: pending_locations, cached_sessions + DAOs
├── authentication/   Keystore-encrypted token store, AuthRepository, token refresh, logout cleanup
├── data/             TrackingRepositoryImpl (queue, backoff, end-session semantics), DataStore
│                     stores, Room stores, runtime state holder
├── tracking/         Foreground LocationTrackingService + AutoTrackingService (standby/active),
│                     WorkNotificationListener, WorkSignalTracker heuristic, LocationCollector,
│                     notification factory, WorkManager scheduler/worker
├── presentation/     Compose design-system usage, ViewModels, screens, navigation, en/ar strings
├── backend/          Zero-dependency local backend implementing the provisional contract
│                     (Node.js 18+), optional mirror to the Rider Garage Firebase RTDB
├── docs/             API contract, build, release, testing guides
├── artifacts/        Built debug APK
└── gradle/           Version catalog (libs.versions.toml)
```

Dependency direction: `presentation → domain/core/network`, `data → domain/network/database`,
`authentication → domain/network`, `tracking → domain/common`, `app` wires everything through Hilt.
`TrackingRepositoryImpl` has no Android imports and is unit-tested on the JVM with fakes.

## Hosted backend (no laptop needed) and local development

**Production:** the app talks to `https://rider-garage-anon-s-projects4.vercel.app/` — the CourierTrack API is
deployed with the Rider Garage website on Vercel (GitHub push to `main` auto-deploys) and persists
users, tokens, sessions and GPS points in the Rider Garage Firebase RTDB (`couriertrack` node).
Live positions are mirrored to `drivers/{courierId}/location` for the website map. Nothing runs on
a laptop. See [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) for the architecture, data model and
security notes.

**Local/offline development:** a self-contained reference backend lives in `backend/` (Node.js
18+, **zero npm dependencies**). It implements the same contract
(`/api/auth/login`, `/api/auth/refresh`, `/api/tracking/...`), seeds two demo couriers, persists
state in `backend/data/store.json`, and mirrors live locations into Firebase RTDB.

```powershell
# Terminal 1 — optional local development backend on port 8787
cd couriertrack\backend
node server.mjs          # prints emulator URL http://10.0.2.2:8787/ and a LAN URL for phones
```

- **Production APK**: install `artifacts/CourierTrack-debug.apk` and link with the App ID from a
  Rider Garage driver profile (in the current Firebase data `9874562` belongs to `DRV-001`,
  younis adel). It works anywhere with internet — no PC needed.
- **Local backend on emulator**: point a debug build at `http://10.0.2.2:8787/` via
  `-PCOURIERTRACK_DEBUG_API_BASE_URL=http://10.0.2.2:8787/` or **Settings → Connection (debug)**.
- **Local backend on a physical phone on the same Wi-Fi**: tap **Debug server: …** on the Login
  screen and enter the LAN URL printed by the backend, e.g. `http://192.168.1.20:8787/`.
- Demo accounts on the backend: `courier@couriertrack.local` / `123456` (or
  `ahmed@couriertrack.local` / `123456`). See [`backend/README.md`](backend/README.md) for
  configuration and the Firebase mirror.

A real device/emulator is still required to run the APK; the automated checks in this repository
cover the JVM tests, the backend smoke test (`cd backend; npm test`), lint and release assembly.

## Quick start

```powershell
# From couriertrack/
$env:JAVA_HOME  = "C:\Program Files\Android\Android Studio\jbr"  # JDK 17+
# ANDROID_HOME must point to an installed Android SDK (platform 35, build-tools 35.0.0)
.\gradlew.bat :app:assembleDebug
.\gradlew.bat :common:test :network:testDebugUnitTest :tracking:testDebugUnitTest :data:testDebugUnitTest
```

The debug APK is written to `app/build/outputs/apk/debug/app-debug.apk` and a copy is provided at
`artifacts/CourierTrack-debug.apk`.

Optional overrides (`gradle.properties` / `~/.gradle/gradle.properties` or `-P...`):

```properties
# Optional override for both build types (default is https://rider-garage-anon-s-projects4.vercel.app/)
# COURIERTRACK_API_BASE_URL=https://your-other-backend.example/
# Debug-only local/LAN default override (default is https://rider-garage-anon-s-projects4.vercel.app/)
# COURIERTRACK_DEBUG_API_BASE_URL=http://192.168.1.20:8787/
MAPS_API_KEY=            # leave empty to use the built-in coordinate preview
```

See [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md), [`docs/BUILD.md`](docs/BUILD.md),
[`docs/RELEASE.md`](docs/RELEASE.md) and [`docs/TESTING.md`](docs/TESTING.md) for details,
including the physical-device test checklist.
