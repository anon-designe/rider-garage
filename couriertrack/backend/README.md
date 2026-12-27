# couriertrack-backend (local reference)

> **Production is hosted — no laptop needed.** The Android app defaults to the Vercel-hosted
> CourierTrack API at `https://rider-garage-anon-s-projects4.vercel.app/` (deployed with the Rider Garage website;
> state in the Firebase RTDB `couriertrack` node). See [`../docs/DEPLOYMENT.md`](../docs/DEPLOYMENT.md).
> The Node server below is an optional zero-dependency local reference for offline development and
> automated contract tests.

Self-contained local/demo backend for the CourierTrack Android app. It implements the
[`docs/API_CONTRACT.md`](../docs/API_CONTRACT.md) endpoints so the app works end-to-end out of the
box **locally** — and mirrors live locations by default into the existing Rider Garage Firebase
Realtime Database so the web dashboard shows the courier on its map.

It has **zero npm dependencies** (Node.js 18+ built-ins only) and stores everything in
`backend/data/store.json` (created on first start, git-ignored).

## Run

```powershell
cd couriertrack\backend
node server.mjs
# or: npm start
# Windows: double-click start-backend.bat
```

Startup prints:

- `Local: http://localhost:8787/`
- `Emulator: http://10.0.2.2:8787/` (use this URL from the Android emulator)
- `LAN: http://<your-PC-IP>:8787/` (use one of these from a physical phone on the same Wi-Fi)
- the seeded demo courier logins

Useful scripts:

| Command | Purpose |
| --- | --- |
| `npm start` | Start on port 8787 (override with `PORT=9000`). |
| `npm test` | End-to-end smoke test (starts a throwaway server, checks every endpoint and edge case, including App ID pairing against a local mock Firebase driver database). |
| `npm run reset` | Delete `data/store.json` — fresh demo couriers and empty history on next start. |

### Demo accounts (created on first run)

| Courier | ID | Email | Phone | Password |
| --- | --- | --- | --- | --- |
| Nikos Papadopoulos | `DRV-001` | `courier@couriertrack.local` | `+306900000001` | `123456` |
| Ahmed Hassan | `DRV-002` | `ahmed@couriertrack.local` | `+201000000002` | `123456` |

The app does **not** hardcode or prefill these credentials; they are only seeded in the local
backend so you can log in. Edit `SEED_COURIERS` in `server.mjs` (then `npm run reset`) to add your
own couriers; passwords are stored hashed with scrypt.

The Android app's **primary** Login flow is App ID linking (see below); these password accounts
remain for the fallback login and manual-flow testing. `node smoke-test.mjs` runs 15 checks,
including App ID pairing against a mock Firebase driver database.

## Connecting the Android app

The Android app defaults to the hosted backend `https://rider-garage-anon-s-projects4.vercel.app/` (HTTPS). To use
this local reference server instead, point a **debug** build at it (debug builds allow HTTP;
release builds require HTTPS).

- **Emulator**: start `node server.mjs`, then build/point a debug build at
  `http://10.0.2.2:8787/` (`-PCOURIERTRACK_DEBUG_API_BASE_URL=http://10.0.2.2:8787/` or **Settings
  → Connection (debug)**).
- **Physical phone on the same Wi-Fi**: on the Login screen tap **Debug server: …** (under the
  privacy note) and enter `http://<your-PC-IP>:8787/` (the LAN URL printed by the backend), save,
  then log in. You can also change it later in **Settings → Connection (debug)**.
- **Different port/host**: the in-app debug setting accepts any valid `http://` local/LAN or
  `https://` URL.
- Windows may show a Firewall prompt the first time Node listens — allow it on private networks
  (or run `netsh advfirewall firewall add rule name="CourierTrack backend" dir=in action=allow protocol=TCP localport=8787` in an elevated terminal).

## App ID pairing (no email/password)

`POST /api/auth/pair` links a device to a Rider Garage driver using the driver's **Wolt/eFood App
ID** (`appId` on the driver profile — e.g. `9874562` for `DRV-001` in the current RTDB data):

```json
{ "app_id": "9874562" }
```

- Validates `app_id` against `^[A-Za-z0-9._-]{2,40}$` (otherwise `422`).
- Checks local users (and previously paired drivers) by `appId` first, so re-pairing works even if
  the Firebase lookup is temporarily unavailable.
- Otherwise fetches `GET {FIREBASE_DB_URL}/drivers.json`, finds the driver whose `appId` matches,
  and upserts a local user (`id = driver.id`, name, phone, `appId`, `passwordHash: null`).
- Returns the same token response as login, with `courier.app_id`; unknown App ID → `404`
  `"No driver found with this App ID"`.

> **Security caveat:** App ID pairing is provisional and weak on its own — anyone who knows or
> guesses an App ID can pair. It's intended for local/demo linking with the Rider Garage data.
> Production needs a stronger binding (one-time code issued in the driver profile, device
> approval/attestation). Also remember the Rider Garage RTDB is currently open read/write; pairing
> reads it server-side only.

## Configuration (environment variables)

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `8787` | TCP port. |
| `HOST` | `0.0.0.0` | Bind address (use `127.0.0.1` to restrict to localhost). |
| `DATA_DIR` | `./data` | Where `store.json` lives. |
| `ACCESS_TOKEN_TTL_SECONDS` | `3600` | JWT access-token lifetime (lower it to test 401 → refresh automatically). |
| `REFRESH_TOKEN_TTL_DAYS` | `30` | Refresh-token lifetime. |
| `FIREBASE_DB_URL` | `https://rider-garage-default-rtdb.firebaseio.com` | Rider Garage RTDB URL that receives `drivers/{courierId}/location`. Set to empty to disable the mirror. |
| `FIREBASE_DB_SECRET` | empty | Optional RTDB database secret (Firebase Console → Project settings → Service accounts → Database secrets), sent as `?auth=`. Required: the Rider Garage RTDB rules now deny all direct browser/client access (`database.rules.json`), so the backend must set `FIREBASE_DB_SECRET` to read/write Firebase. |
| `FIREBASE_MIRROR` | `1` | Set `0` to disable the Firebase mirror completely (the smoke test does this). |
| `LOG_REQUESTS` | `1` | Set `0` to silence the one-line method/path/status log (never logs bodies or tokens). |

## Show the courier on the Rider Garage dashboard (enabled by default)

The dashboard (`src/types/driver.ts`) reads `drivers/{driverId}/location` from Firebase RTDB
(`{ lat, lng, updatedAt, accuracy, heading, speed }`). The bundled backend mirrors every accepted GPS
fix there by default — no configuration needed:

```powershell
node server.mjs   # logs "Firebase mirror: enabled -> https://rider-garage-default-rtdb.firebaseio.com"
```

On startup the backend also re-pushes the latest stored location per courier, so sessions recorded
while the mirror was off still show up after a restart. Each fix is coalesced per courier and written
fire-and-forget (8 s timeout) to `drivers/DRV-001/location` (or whichever courier id is logged in).
The dashboard has a driver `DRV-001` (and `DRV-002`), so its marker moves live while the app tracks.

To disable the mirror, run `$env:FIREBASE_MIRROR="0"; node server.mjs` (or set `FIREBASE_DB_URL=""`).
If your RTDB rules later require authentication, also set
`$env:FIREBASE_DB_SECRET="<database secret>"`.

## Contract implemented

See [`../docs/API_CONTRACT.md`](../docs/API_CONTRACT.md) for full details. Summary:

| Method | Path | Auth | Success | Errors |
| --- | --- | --- | --- | --- |
| `GET` | `/health` | no | `200 {ok, service, time, firebaseMirror}` | — |
| `POST` | `/api/auth/login` | no | `200 {success, data:{access_token, refresh_token, expires_in, courier}}` | 400 missing fields, 401 wrong credentials |
| `POST` | `/api/auth/refresh` | no | `200` same token payload; refresh token rotates | 400 missing, 401 invalid/expired/reused |
| `POST` | `/api/auth/pair` | no | `200` same token payload as login (`courier.app_id` set) | 422 missing/invalid `app_id`, 404 unknown App ID |
| `POST` | `/api/auth/auto` | no | `200` same token payload as login; stores `deviceLinks[device_id] → courierId` | 404 no driver resolvable, 409 multiple drivers without `COURIERTRACK_AUTO_COURIER_ID` |
| `POST` | `/api/tracking/sessions/start` | Bearer | `200 {success, data:{session_id, courier_id, platform, started_at}}` | 401, 422 bad platform/device, 409 active session exists |
| `POST` | `/api/tracking/location` | Bearer | `200 {success, data:{accepted:true, session_id, point_count, distance_meters}}` | 401, 403 wrong courier, 410 unknown/ended session, 422 invalid fix |
| `POST` | `/api/tracking/sessions/end` | Bearer | `200 {success, data:{session_id, ended_at, duration_seconds, distance_meters}}` | 401, 403 wrong courier, 404 unknown, 410 already ended |
| `GET` | `/api/tracking/sessions?page=&page_size=` | Bearer | `200 {success, data:{items, page, page_size, total, has_more}}` | 401 |

Security notes: passwords are hashed with scrypt + per-user salt; access tokens are HS256 JWTs
signed with a secret persisted in `store.json`; refresh tokens are random 256-bit values stored
only as SHA-256 hashes and rotated on every refresh; request logs contain no bodies/tokens; user
objects returned by the API never include password hashes. This is a development/reference backend
— for production, put it behind HTTPS (reverse proxy) and use a proper database.

## Contract / edge-case behaviour relied on by the app

- One active (not ended) session per courier → `409` on a second start.
- Locations are only accepted for the courier's own active session; after end or for an unknown
  session the server answers `410`, which the app treats as "session expired/rejected" (never
  retries forever).
- Ending an already ended session → `410` (app treats it as already ended, success).
- Ending an unknown session → `404` (app also treats `404` on end as already ended).
- Server-side distance uses haversine between consecutive accepted points; history is newest-first
  and paginated with `has_more`.
- Restarting the server preserves users, sessions, locations and refresh tokens.
