# Provisional API contract

> **Status: PROVISIONAL — not confirmed by the backend team.**
>
> The production backend API documentation was not available during implementation. The
> endpoints, field names and response shapes below are an explicit, centralised assumption that
> matches the brief's provisional routes. They have **not** been verified against a real server.
> Responses are parsed tolerantly (common envelope variants are accepted) and explicit negative
> acknowledgements are never treated as success. When the real contract arrives, update only
> `network/src/main/kotlin/com/couriertrack/network/` (API interface, DTOs, parsers) and keep the
> domain/repository layers unchanged.

## Base URL

- Compile-time default per build type (`network/build.gradle.kts`, validated by
  `ApiConfig.resolveBaseUrl`): **both debug and release** → `https://rider-garage-anon-s-projects4.vercel.app/`,
  the hosted HTTPS backend deployed together with the Rider Garage website (see
  [`docs/DEPLOYMENT.md`](DEPLOYMENT.md)). It runs 24/7 on Vercel with Firebase RTDB persistence,
  so the APK works anywhere with no PC/laptop server running.
- Overrides: `-PCOURIERTRACK_API_BASE_URL=https://...` (`gradle.properties`,
  `~/.gradle/gradle.properties` or command line) for both build types, and
  `-PCOURIERTRACK_DEBUG_API_BASE_URL=http://10.0.2.2:8787/` for local development in debug builds.
  In debug builds the base URL can also be changed at runtime from **Settings → Connection (debug)**
  (`DebugBaseUrlStore` + `DynamicBaseUrlInterceptor`); release builds never read that override.
- Must be `https://` in release. In debug builds `http://` is accepted only for local/LAN hosts
  (`localhost`, `*.local`, loopback/`10.0.0.0/8`/`172.16.0.0/12`/`192.168.0.0/16`). A trailing `/`
  is added automatically; base-path prefixes are preserved (including by the debug rewrite).
- Endpoint paths are relative to the base URL, so a reverse-proxy path prefix is preserved.

> **Hosted backend:** the Vercel project serves the same endpoints from
> `src/app/api/auth/{login,pair,refresh}`, `src/app/api/automation/event`,
> `src/app/api/tracking/...` and `/health` (implemented in
> `src/lib/couriertrack/backend.ts`, state under the Firebase RTDB `couriertrack` node). Tokens are
> opaque 256-bit random values stored only as SHA-256 hashes; password hashes never leave the
> server. Live locations are mirrored to `drivers/{courierId}/location` for the website map.
>
> **Local reference:** `couriertrack/backend/` (`server.mjs`, zero npm dependencies) implements the
> same contract for offline development and tests; it uses a local JSON file and HS256 JWTs.
> `npm test` in that folder runs 17 end-to-end checks (including App ID pairing and no-app
> automation against a mock
> Firebase driver database). The Android app defaults to the hosted Vercel backend; point a debug
> build at the local server only when developing offline.

## Authentication

- Login/refresh return an **access token** (Bearer, sent as `Authorization: Bearer <token>` on all
  tracking endpoints) and a **refresh token**. The hosted backend issues opaque random tokens
  stored only as SHA-256 hashes; the local reference backend issues HS256 JWTs. The client treats
  access tokens as opaque and never parses them.
- Tokens are stored encrypted with an Android Keystore key; plaintext is never persisted or logged.
- On `401`/`403` for a non-auth request the app calls `POST /api/auth/refresh` once, retries the
  request, and on failure emits a session-expired event that returns the user to Login.
- **Pairing with a Wolt/eFood App ID** (provisional, no email/password): the courier enters the
  `appId` shown on their Rider Garage driver profile (e.g. `9874562`). `POST /api/auth/pair`
  resolves that App ID to a driver and returns the same token shape as login, so the app can link
  the device and enable automatic work-triggered tracking. The reference backend looks up local
  users first (so re-pairing still works when Firebase is unreachable) and otherwise reads
  `drivers.json` from the Realtime Database (`FIREBASE_DB_URL`).
  > **Security caveat:** an App ID alone is a weak authenticator — anyone who knows or guesses an
  > App ID can pair and receive tracking tokens. Treat pairing as provisional; production needs a
  > stronger device/account binding (e.g. one-time code issued in the Rider Garage profile, device
  > approval or attestation) before relying on it for real couriers.

## Endpoints

### `POST /api/auth/login`

Request (exactly one of `email` or `phone` is sent, based on what the courier typed):

```json
{ "email": "courier@example.com", "password": "********" }
{ "phone": "+306900000000", "password": "********" }
```

Expected response (any of the tolerated shapes):

```json
{
  "success": true,
  "data": {
    "access_token": "jwt-or-opaque-token",
    "refresh_token": "refresh-token",
    "expires_in": 3600,
    "courier": { "id": "courier-1", "name": "Nikos", "email": "courier@example.com", "phone": "+306900000000", "vehicle": "Scooter", "app_id": "9874562" }
  }
}
```

`app_id` (or camelCase `appId`) is the Wolt/eFood App ID from the Rider Garage driver profile.
When present, the app stores it with the profile and switches to automatic work-triggered
tracking (no manual start/stop). A login/pair profile without `app_id` keeps the manual flow.

Tolerated aliases: flat payload without `data`/`success`; `token`/`accessToken` for
`access_token`; `refreshToken` for `refresh_token`; `expiresIn` for `expires_in`; `expires_at`
(ISO-8601); `courier_id`/`courierId`; `courier` object or top-level courier fields. `expires_in`
may be seconds from now (numeric) or an absolute epoch/ISO value — the app normalises it. If no
courier id is returned, the JWT `sub` (if the token is a readable JWT) or the typed identifier is
used as the display id.

A `success=false`/`ok=false` body or a missing access token is a failure, never a success.

### `POST /api/auth/auto` (zero-touch device linking — primary flow)

Request:

```json
{ "device_id": "android-stable-device-id" }
```

The app calls this automatically on first launch (and whenever the stored session is unusable).
Resolution order on the backend:

1. A stored device binding (`couriertrack/devices/{deviceId}` → courier id) wins.
2. `COURIERTRACK_AUTO_COURIER_ID` (server env) selects an explicit driver id.
3. With exactly one Rider Garage driver, that driver is linked automatically.

The response is the **same token shape as login**, and the device binding is stored so later
launches re-link instantly. Errors: `404` when no driver/courier can be resolved, `409` when
multiple drivers exist and `COURIERTRACK_AUTO_COURIER_ID` is not set. The app falls back to the
App-ID/ login screen only when this endpoint cannot succeed (e.g. backend unreachable).

> **Security caveat:** zero-touch linking trusts the device id alone. Anyone who installs the app
> gets linked to the default courier. Acceptable for a single-courier system; before multi-courier
> production use, replace with device approval/attestation or one-time pairing codes.

### `POST /api/auth/pair` (fallback — App ID pairing, no password)

Request:

```json
{ "app_id": "9874562", "device_id": "android-stable-device-id (optional)" }
```

`app_id` must match `^[A-Za-z0-9._-]{2,40}$`; otherwise `422`. The backend resolves the driver by
`appId` in the Rider Garage driver data and returns the **same response shape as login** (token
fields + `courier` with `id`, `name`, `phone`, `app_id`). No password or `passwordHash` is shipped
to the client. Unknown App ID → `404` with a human message (`DRIVER_NOT_FOUND` in the app).
The app validates the App ID locally first (`InputValidator.validateAppId`) and always remembers
the paired session (Keystore-encrypted tokens), because automatic tracking must stay armed.

### `POST /api/auth/refresh` (expected by the 401 retry flow)

Request: `{ "refresh_token": "<refresh-token>" }`
Response: same token fields as login (at minimum `access_token`, optionally a rotated
`refresh_token`/`expires_in`).

### `POST /api/automation/event` (no-app clients — iOS Shortcuts / Android MacroDroid)

A single-call alternative for riders who use automation apps instead of the CourierTrack APK.
It identifies the driver by the App ID + phone already stored in Rider Garage, issues a short-lived
token internally, then reuses the normal tracking handlers — so sessions and locations land in the
same place as Android/iPhone app traffic. The setup page is at `/automation`.

Common fields: `app_id`, `phone` (country prefix tolerated), `device_id` (optional label),
and `event`:

| `event` | Extra fields | Effect |
|---|---|---|
| `start` | `platform` (`WOLT`/`EFOOD`/`OTHER`) | Starts a session |
| `location` / `ping` | `latitude`, `longitude`, `accuracy`, optional `speed`, `bearing`, `altitude`, `timestamp` | Adds a fix to the active session |
| `end` / `stop` | optional `session_id` | Ends the active session |

`session_id` is optional for `location`/`end`; the active session is looked up automatically.
Errors: `422` for missing/invalid fields, `404` when no driver matches App ID + phone, `409` when
there is no active session to update.

> **Security caveat:** App ID + phone is a weak shared identifier — anyone who knows both can
> report tracking for that driver. Intended for a trusted fleet only; replace with a per-driver
> one-time secret before any wider rollout. The setup page displays the same warning.

### `POST /api/tracking/sessions/start`

Request:

```json
{ "platform": "WOLT", "device_id": "android-stable-device-id" }
```

`platform` is one of `WOLT`, `EFOOD`, `OTHER`. Couriers using the manual flow select it; App-ID
linked profiles are tracked automatically and the app infers `WOLT` or `EFOOD` from the work app
that triggered tracking (Wolt/eFood foreground or work notification; see `docs/TESTING.md`).
`device_id` is derived on-device (`Settings.Secure.ANDROID_ID` hash fallback).

Expected response: JSON object (with or without `success`/`data` envelope) containing a session id
in `session_id`, `sessionId` or `id`, and optionally a start time in `started_at`, `startedAt`,
`start` (ISO-8601 string or seconds/milliseconds epoch). Missing id or explicit negative
acknowledgement is a failure. `409 Conflict` means another session is already active and is
surfaced as such.

### `POST /api/tracking/location`

Request (null optional fields are omitted):

```json
{
  "courier_id": "courier-1",
  "session_id": "session-123",
  "platform": "WOLT",
  "latitude": 37.9838,
  "longitude": 23.7275,
  "accuracy": 12.5,
  "speed": 4.2,
  "bearing": 180.0,
  "altitude": 42.0,
  "timestamp": "2026-01-15T10:00:00Z"
}
```

`accuracy` is metres, `speed` m/s, `bearing` degrees, `timestamp` UTC ISO-8601. The app sends a
location only after local validation (valid coordinates, accuracy within threshold, not a
duplicate). A success is either any 2xx without an explicit negative flag, or a body whose
envelope does not explicitly say failure. `2xx` with `success=false`, `accepted=false`, `ok=false`
or a `rejected`/`failed`/`error` status **is treated as a failure**:
- `400`/`422` or explicit business rejection → record kept but flagged rejected (not retried),
  remaining queue continues.
- network errors, `408`, `429`, `5xx`, `401` (after failed refresh), unknown → retryable; queue
  order is preserved and a backoff retry is scheduled.
- `410` → session expired.

### `POST /api/tracking/sessions/end`

Request: `{ "session_id": "session-123" }`

Called **after** queued locations are flushed. An empty 2xx, or a 2xx envelope that is not an
explicit negative acknowledgement, confirms the end. `410` or `404` for this endpoint is treated as
"already ended" (success). Any other failure leaves the active session flagged `endPending`, caches
the session locally as `PENDING_SYNC`, and retries; the UI never reports it as synced until the
backend confirms.

### `GET /api/tracking/sessions?page=1&page_size=20`

Expected response (any tolerated shape):

```json
{
  "success": true,
  "data": {
    "items": [
      {
        "session_id": "session-123",
        "platform": "WOLT",
        "started_at": "2026-01-15T10:00:00Z",
        "ended_at": "2026-01-15T10:30:00Z",
        "duration_seconds": 1800,
        "distance_meters": 5200,
        "courier_id": "courier-1",
        "status": "completed"
      }
    ],
    "has_more": true
  }
}
```

Tolerated roots: array, `items`/`sessions`/`data.items`/`data.sessions`/`results`; optional
`has_more`, `hasMore`, `next_page`/`nextPage`, `total` with page arithmetic. Field aliases:
`session_id`/`sessionId`/`id`, `started_at`/`startedAt`/`start`, `ended_at`/`endedAt`/`end`,
`duration_seconds`/`duration_ms`/`duration`, `distance_meters`/`distance`, `sync_status`/
`syncStatus`. Entries without an id or start time are skipped rather than fabricated. Sessions
without `ended_at` are marked `PENDING_SYNC` locally; ended remote sessions are `SYNCED`.

## Provisional error mapping (`ApiErrorMapper`)

| HTTP status | Operation | App error code | Retryable |
| --- | --- | --- | --- |
| 401/403 | login | `INVALID_CREDENTIALS` | no |
| 401/403 | refresh | `TOKEN_EXPIRED` | retryable for queue, triggers re-auth |
| 401/403 | other | `UNAUTHORIZED` (after refresh attempt) | retryable |
| 409 | any | `SESSION_ALREADY_ACTIVE` | no |
| 410 | any | `SESSION_EXPIRED` | no (treated as ended for end-session) |
| 404 | end session | `SESSION_EXPIRED` | no |
| 404 | pair | `DRIVER_NOT_FOUND` | no |
| 400/422 | login | `INVALID_CREDENTIALS` | no |
| 400/422 | pair | `VALIDATION` | no |
| 400/422 | other | `VALIDATION` | no (record flagged rejected) |
| 408/429 | any | `SERVER_ERROR` | yes |
| 5xx | any | `BACKEND_UNAVAILABLE` | yes |
| IO/transport failure | any | `NETWORK_UNAVAILABLE` | yes |

If the production backend uses different error codes or envelope flags, adjust `ApiCall.kt`,
`ApiParsers.kt` and `dto/Dtos.kt`; the queue/backoff/session semantics live in
`data/repository/TrackingRepositoryImpl.kt` and are covered by unit tests.

## What is intentionally not assumed

- No push/WebSocket channel, no geo-fencing, no server-computed "today" summary (computed on-device
  from today's cached completed sessions).
- No server-side work detection: when Wolt/eFood is "being worked" is inferred entirely on-device
  from notification presence and foreground-app usage access (heuristic; package ids must be
  validated against the installed courier apps — see `docs/TESTING.md`).
- No verified real-backend pairing: App ID pairing is a provisional route of the reference backend,
  and App ID alone is weak authentication.
- The Rider Garage RTDB is currently publicly readable/writable; the serverless backend in the
  Rider Garage repo stores its state under `couriertrack` there. Secure the RTDB rules and set
  `FIREBASE_DB_SECRET` (or migrate to Firebase Auth) before handling real courier data.

## What is intentionally not assumed
