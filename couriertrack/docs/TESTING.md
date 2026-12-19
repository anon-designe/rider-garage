# Testing guide

## Automated tests (JVM, no device needed)

```powershell
.\gradlew.bat :common:test :network:testDebugUnitTest :tracking:testDebugUnitTest :data:testDebugUnitTest --console=plain
```

Results are written under `<module>/build/reports/tests/`.

- `common` — 25 tests across 5 classes: `InputValidatorTest` (including App ID validation),
  `GeoMathTest`, `FormattersTest`, `SyncPolicyTest`, `JwtUtilsTest`.
- `network` — `NetworkContractTest` (16 tests): HTTPS-only base URL rules for release, local/LAN
  cleartext allowance for debug, debug override URL rewrite, HTTP error mapping (including pair
  404/422/401), tolerant login/pair/start/ack/history parsing, `app_id` DTOs, explicit negative-ack
  rejection, DTO field names.
- `tracking` — `WorkSignalTrackerTest` (14 tests, pure Kotlin, injected clock): foreground work
  window + grace expiry, ongoing-notification liveness and removal, listener reconnect sync
  clearing stale ongoing presence, notification qualification only with recent foreground/open
  window, priority and multi-platform resolution, stale-signal retention, work app package mapping.
- `data` — `TrackingRepositoryImplTest` (22 tests, pure Kotlin fakes): start/single-session rules,
  validation and duplicate suppression, online send/delete, offline queue + retry scheduling,
  backoff gating, batch stop on retryable failure to preserve order, rejected record handling,
  flush-before-end ordering, deferred end while the queue is in backoff, pending-session caching
  and confirmation, 410/expired handling, history merge/cache fallback/paging.

`data` tests exercise the real repository logic (not mocks of Android). Room DAOs, the foreground
service, permissions and the network stack against a live server require a device/emulator.

### Backend smoke test (bundled local backend)

```powershell
cd backend
npm test
```

Starts `server.mjs` on a random port with a temporary data directory and runs 15 end-to-end checks
against the provisional contract: health, 404 JSON, login validation by email/phone, refresh-token
rotation/reuse rejection, bearer enforcement, session start + single-active-session 409, location
validation (422/410), accepted locations updating point count/distance, cross-courier 403,
session end + 410 on further locations, history pagination, persistence across a server restart,
and App ID pairing (422 validation, 404 unknown App ID, pairing a driver from a local mock Firebase
driver database, cached re-pair after deleting the local user, paired token valid for tracking).

## Debug APK

- `couriertrack/artifacts/CourierTrack-debug.apk` (applicationId `com.couriertrack.app.debug`,
  versionName `1.0.0-debug`, minSdk 26, targetSdk 35).
- Rebuild anytime with `.\gradlew.bat :app:assembleDebug`; output is
  `app/build/outputs/apk/debug/app-debug.apk`.
- The debug build defaults to the hosted HTTPS backend `https://rider-garage-anon-s-projects4.vercel.app/` and can
  be pointed at a local/LAN backend (plain HTTP allowed only for local/LAN hosts).
- Hosted backend smoke check (no laptop server needed; deployment protection must be off):
  `GET https://rider-garage-anon-s-projects4.vercel.app/health` and
  `POST /api/auth/pair {"app_id":"9874562"}`. If the check returns `302` to `vercel.com/sso-api`,
  disable Vercel Authentication in the Vercel project's Deployment Protection settings.

## Physical-device test plan

> The Android app defaults to the hosted HTTPS backend at `https://rider-garage-anon-s-projects4.vercel.app/` (the
> Vercel deployment of Rider Garage + Firebase RTDB), so the APK works out of the box on any phone
> with internet and no PC server running. For offline/local backend development, start
> `cd backend; node server.mjs` and point a debug build at it from the Login screen **Debug
> server: …** link (or **Settings → Connection (debug)**), e.g. `http://192.168.1.20:8787/`; the
> emulator can use `http://10.0.2.2:8787/` via `-PCOURIERTRACK_DEBUG_API_BASE_URL=...`.
> Never place a password or token in logs or screenshots shared externally.

### 0. Install

```powershell
adb install -r artifacts\CourierTrack-debug.apk
adb shell pm grant com.couriertrack.app.debug android.permission.POST_NOTIFICATIONS
```

(Only grant notifications via adb on API 33+ if you want to pre-approve it; leave location
permissions ungranted to verify the runtime prompts.)

### 1. First launch, language & RTL

1. Launch the app — Splash is followed by Login when no token is stored.
2. Settings → Language → **العربية**: all text switches to Arabic and the whole layout mirrors
   (RTL); tabs, cards, buttons and chevrons flip sides.
3. Switch to English, then System. Kill and relaunch — the language persists (AppCompat locale
   storage on API < 33, platform locales on API 33+).
4. Toggle Theme System / Light / Dark and verify all screens and dialogs remain readable.

### 2. Login validation & authentication

0. Debug builds only: the Login screen footer shows **Debug server: https://rider-garage-anon-s-projects4.vercel.app/**
   (or the saved override). Tapping it opens a dialog to change/reset the backend URL (e.g. to a
   local `http://192.168.1.20:8787/` for development); an invalid URL is rejected inline, and
   saving applies to the very next request. Release builds show no such link.
1. Submit empty / invalid identifier and a short password → inline validation, no network call.
2. With a wrong password (against the backend) → error shown, no crash, no credentials logged
   (`adb logcat | Select-String -Pattern 'password'` should show nothing from the app).
3. Successful login → Dashboard shows courier name/ID; token stored encrypted (inspect app data:
   preference files contain no plaintext access token).
4. Kill the app and relaunch → lands on Dashboard without logging in again.
5. Expire/invalidate the access token server-side → next call triggers refresh once; if refresh
   fails the app returns to Login and clears protected navigation state.

### 3. Permissions, GPS, consent, start session

1. Dashboard shows platform chips (Wolt / eFood / Other), GPS status, signal, internet status.
2. Select a platform, tap **START SESSION**:
   - Consent dialog explains what is collected and why; Cancel aborts with no session started.
   - Allow → runtime prompt for location (FINE + COARSE); on Android 13+ also notifications.
   - Deny both location permissions → permission-denied dialog with a button to open app settings;
     no session and no foreground service appear.
   - Grant COARSE only (deny FINE) → "approximate location only" dialog explains precision is
     insufficient; no session starts.
3. Turn device location off, tap START → GPS-disabled dialog with an action to open Location
   settings; enabling GPS refreshes status on resume.
4. With permissions and GPS on: START SESSION calls the backend start endpoint, then the
   foreground service starts, and Active Tracking opens automatically.
   - Notification appears immediately with elapsed time and *Return* and *Stop tracking* actions.
   - If Android refuses the foreground service start, the app calls end-session and shows a clear
     failure message instead of leaving a server session running.

### 4. Active tracking

1. Verify live latitude/longitude, accuracy, speed, duration ticking each second, last sync and
   pending queue counts update.
2. With an empty `MAPS_API_KEY` build: the branded coordinate preview card shows; tapping it opens
   the device map app. With a key configured (and Play Services available): a live Google Map with
   a marker shows and follows the fix.
3. Walk/drive a few tens of metres (or use `adb emu geo fix <lng> <lat>` on an emulator): new
   points are sent at the configured interval (default 5 s). Standing still produces no flood of
   duplicate points (duplicate suppression < 1.5 m within 60 s).
4. Change interval in Settings (5–60 s) while tracking and confirm fixes arrive at the new cadence.
5. Background the app and lock the screen for several minutes → notification stays, elapsed time
   keeps updating, points keep streaming, and WorkManager/maintenance does not kill tracking.
6. **Stop tracking** from the notification → session end flow runs on the repository after the
   service stops; session ends (or shows end-pending if offline) and notification disappears.
7. Optionally check battery guidance in Settings → battery optimization status and the
   instructions dialog. Whitelist the app on OEM devices that aggressively kill background work.

### 5. Offline queue, backoff, end-pending

1. Start a session, then enable airplane mode (or block network) for 30–60 s while moving.
   - Submission keeps returning queued success; Dashboard/Active Tracking shows pending queue > 0
     and offline status; notification keeps running.
2. Re-enable network → queued points are sent in chronological order (verify timestamps order on
   the server), queue drains to 0, last-successful-transmission updates, sync banner clears.
3. While offline, tap END SESSION:
   - Collection stops immediately; service and notification stop.
   - The app shows "session end pending" (never "ended successfully"); Dashboard shows the pending
     end state; History shows the session as `PENDING_SYNC`.
   - Reconnect → queue flushes first, then the end call confirms; session becomes `SYNCED` and
     active/pending state clears.
4. With the queue still in backoff right after a failed upload, end session → end stays pending
   until queued points are delivered (order preserved: locations before end).
5. If the server reports the session already ended (410 / already-ended response), the app
   finalizes it locally as ended.

### 6. Process death / recovery

1. Start a session and confirm points flow.
2. Kill the process: `adb shell am force-stop com.couriertrack.app.debug` or swipe it from recents.
3. Relaunch the app: the persisted active session and queued points are restored, background sync
   is re-scheduled, and if Android permits the sticky foreground service restarts while the session
   is still active (a notification is required by the OS for continued location access; if Android
   blocks the restart, the UI shows tracking inactive with a resume action).
4. Reboot the device with an active session: on next app open, state is consistent (no duplicate
   sessions, no silent data loss), and any queued points are queued for sync.

### 7. History

1. Finish at least 2 sessions; open History → newest first, pagination loads more, loading and
   empty states render.
2. Tap a session → detail dialog shows platform, start/end, duration, distance, sync status.
3. Offline with cached history → list shows cached sessions with a visible "cached data" warning
   banner and retry action. Offline with no cache → honest error with retry.
4. Pending-sync sessions appear with their status badge and merge on page 1 after refresh.

### 7b. Automatic tracking (zero-touch primary flow)

> **Primary flow (no input):** fresh install → Splash links the device automatically via
> `POST /api/auth/auto` (device id → default courier) → Dashboard. No App ID, email or password is
> ever requested. The App-ID screen only appears as a fallback when the backend cannot be reached.
> Test: fresh install with the backend running → app lands on the Dashboard without any input;
> kill and relaunch → stays linked; block the backend (airplane mode) → fallback login screen with
> an honest error, and relinking succeeds when the backend returns.

> Requires a physical/emulated device with the real Wolt Courier and eFood Rider apps (or stubbed
> packages with the same ids) because work detection is based on the device's notifications and
> foreground usage. **Package names must be validated on real installs:** the app monitors
> `com.wolt.courierapp` (Wolt) and `com.logistics.rider.efood` (eFood) — see
> `tracking/.../auto/WorkAppPackages.kt`. If the installed courier apps use different ids in your
> region, update that object and rebuild.

1. Fresh app (or after logout) → Login shows **Link your driver account** with the App ID field.
   - Empty / 1-char / spaces / invalid chars → inline validation, no network call.
   - Random unknown App ID → server `404` → "No driver was found with this App ID" message.
   - Enter `9874562` (live driver `DRV-001` in Rider Garage) with the backend running and able to
     reach Firebase → Dashboard shows the driver name and the **Auto-tracking ready** card.
     Settings → Account shows the linked App ID. Background/terminate and relaunch the app → stays
     paired (tokens are remembered, Keystore-encrypted).
2. Dashboard shows the **Finish auto-tracking setup** checklist. Grant each item and confirm the
   checklist turns green as you return to the app:
   - precise location (FINE + COARSE prompt) and Location/GPS enabled;
   - notifications (POST_NOTIFICATIONS on Android 13+);
   - **Notification access** (system list → CourierTrack work detection → Allow);
   - **Usage access** (system list → CourierTrack → Permit usage tracking);
   - battery optimization off (recommended/optional).
   No manual Start/Stop buttons or platform selector are shown for App-ID profiles.
3. Arm the standby service (it starts automatically when the app is visible). The ongoing
   "Auto-tracking ready" notification appears; **no location is collected yet** (no session).
4. Open Wolt (or eFood) and keep it in the foreground for a few seconds: within a couple of seconds
   the app opens a Wolt session, the Active Tracking screen / Dashboard card shows automatic
   tracking active for that platform, and the notification switches to the active tracking
   notification without a Stop action. The Rider Garage website map shows the driver moving.
   - Triggering via notifications only: keep the work app's ongoing/online notification (or post a
     notification within 10 minutes of opening the app) with the screen off → tracking starts.
   - An unrelated marketing notification from the work app long after it was opened must NOT start
     tracking.
5. Leave the work app (home screen / another app) and wait ~3 minutes (idle grace 180 s) with no
   ongoing notification: collection stops, the session ends automatically (flush queue → end
   confirmed), the notification returns to standby, and the Rider Garage map stops updating.
6. While offline, work is detected → app retries opening a session every ~15 s and shows "Work
   detected" / retrying; reconnect → session starts by itself. While offline, work stops → session
   ends locally as pending and is confirmed automatically on reconnect (order preserved).
7. Settings → Auto-tracking: toggle off → standby stops and any active auto session ends; toggle on
   → standby re-arms. Logout while auto session active → ends session, stops auto, returns to Login.
8. Backend check: `POST /api/auth/pair` with `{"app_id":"9874562"}` returns a token whose
   `courier.id` is `DRV-001` and includes `app_id`; tracking endpoints then write locations for
   `DRV-001` (mirrored to Firebase `drivers/DRV-001/location` when the mirror is enabled).
9. Permission denial paths: deny notification access/usage access → checklist stays amber with an
   action opening the relevant system screen; auto-tracking still arms in standby but work can
   only be detected once the accesses are granted.

**Not verifiable without a device:** real OEM background-service behaviour, actual Wolt/eFood
package ids and notification flags, and end-to-end auto triggering against the live apps. These
must be validated manually on a physical phone (and adapted in `WorkAppPackages` if needed).

### 8. Settings, logout, data cleanup

1. Account section shows name/email/phone (and linked App ID for auto profiles).
2. Manual profile: Logout while a session is active → blocked with "end the session first"
   guidance. App-ID profile: logout stops auto-tracking and ends the active session.
3. End the session, then Logout → returns to Login; encrypted tokens, active session, offline
   queue and cached history are cleared locally.
4. Open Privacy Policy / Terms (placeholder copy), and check Version shows `1.0.0-debug`.
5. Rotate the device and switch dark mode on every main screen — no crashes, state preserved.

### 9. Release verification (optional but recommended)

- Build with a real keystore (`docs/RELEASE.md`), install on a clean device, and repeat sections
  1–8. Verify release has no HTTP logs (`adb logcat` shows no OkHttp `-->` lines), the app rejects a
  non-HTTPS base URL at startup, and the base URL points at production.

### What cannot be verified here

- Real-backend confirmation of routes, status codes and JSON envelopes for the **production**
  backend (contract is provisional — see `docs/API_CONTRACT.md`). The bundled `backend/` is a
  reference implementation of the same contract and passes its own 15-check smoke test, and all
  sync/end flows are covered by pure-Kotlin unit tests, but no production server was available in
  this environment and no emulator/device was attached to run the APK interactively.
- Physical GPS accuracy, OEM battery-kill behaviour and Google Maps rendering need real hardware
  and a configured `MAPS_API_KEY`.
- Automatic Wolt/eFood work detection (notification listener + usage-access foreground polling),
  the real package names and Android background-start restrictions need a real device with the
  courier apps installed. App ID pairing is provisional and weak authentication on its own.
