# Hosted deployment (no laptop required)

The CourierTrack API is deployed **with the Rider Garage website on Vercel**, backed by the
existing Firebase Realtime Database. Nothing needs to run on a courier's or manager's PC/laptop.

## Architecture

- **Website + API**: `https://rider-garage-anon-s-projects4.vercel.app/`
  - Next.js route handlers live in `rider-garage/src/app/api/` (`auth/login`, `auth/pair`,
    `auth/refresh`, `automation/event`, `tracking/location`, `tracking/sessions`,
    `tracking/sessions/start`, `tracking/sessions/end`) and `src/app/health/route.ts`.
  - No-app setup page: `/automation` — generates the App ID + phone identity and ready-to-copy
    request bodies for iOS Shortcuts and Android MacroDroid.
  - Shared implementation: `src/lib/couriertrack/backend.ts` (Node runtime, no extra npm packages).
  - Deploy flow: every push to `main` on GitHub (`anon-designe/rider-garage`) triggers the Vercel
    production deployment automatically. No local process or tunnel is involved.
  - **Required project setting:** in Vercel → project `rider-garage` → Settings → Deployment
    Protection, disable **Vercel Authentication** (or attach/use a public custom production
    domain). While it is enabled, the generated URL redirects every request to
    `vercel.com/sso-api` (`302`) and the Android app/website clients cannot reach `/health` or the
    API. `https://rider-garage.vercel.app/` is an unrelated site, not this Vercel project.
- **Persistence** — Firebase RTDB `https://rider-garage-default-rtdb.firebaseio.com`:
  - `couriertrack/users/{courierId}` — courier profiles (scrypt password hashes only for demo
    password accounts; App-ID paired drivers have `passwordHash: null`).
  - `couriertrack/accessTokens/{sha256(token)}`, `couriertrack/refreshTokens/{sha256(token)}` —
    opaque tokens with expiry; refresh tokens rotate on every use.
  - `couriertrack/sessions/{sessionId}` — session summary (platform, start/end, distance, point
    count, last location).
  - `couriertrack/courierSessionIds/{courierId}/{sessionId}` — per-courier history index.
  - `couriertrack/activeSessions/{courierId}` — current active session id (enforces one session).
  - `couriertrack/locations/{sessionId}/{pushId}` — accepted GPS points.
  - `drivers/{courierId}/location` — live location mirrored for the Rider Garage website map
    (`{ lat, lng, updatedAt, accuracy, heading?, speed? }`).
- **Durability**: all endpoints are stateless serverless functions; RTDB is the single source of
  truth, so cold starts, multiple Vercel instances and laptop shutdowns do not lose state.
- **Health**: `GET https://rider-garage-anon-s-projects4.vercel.app/health` returns
  `{ ok: true, service: "couriertrack-backend", runtime: "vercel-serverless", firebaseMirror: true }`.

No environment variables are required for the default Rider Garage Firebase project. Optional
overrides: `COURIERTRACK_FIREBASE_DB_URL` (or `FIREBASE_DB_URL`), `FIREBASE_DB_SECRET`,
`FIREBASE_MIRROR=0`, `ACCESS_TOKEN_TTL_SECONDS`, `REFRESH_TOKEN_TTL_DAYS`,
`COURIERTRACK_AUTO_COURIER_ID` (driver id used for zero-touch auto-linking when several drivers
exist; with a single driver no variable is needed).

## Android app

Both debug and release builds default to `https://rider-garage-anon-s-projects4.vercel.app/` (`ApiConfig` and
`network/build.gradle.kts`). Install the APK — **no login, no App ID entry**: the app links itself
automatically via `POST /api/auth/auto` using its stable device id, grant the requested
permissions/access, and tracking starts/stops automatically with Wolt/eFood work.

For local development against `couriertrack/backend/server.mjs`, override a debug build with
`-PCOURIERTRACK_DEBUG_API_BASE_URL=http://10.0.2.2:8787/` or in **Settings → Connection (debug)**.

## No-app automations (Android and iPhone)

Riders who cannot install the APK use the same hosted API through one call:
`POST /api/automation/event`. The driver is identified by the App ID + phone already on their
Rider Garage profile, so there is no token to store or refresh in the automation app.

- **Setup**: open `/automation` on the website, confirm App ID/phone/device label, and copy the
  endpoint and the three request bodies (`start`, `location`, `end`).
- **iPhone — Shortcuts**: personal automations on *When App is Opened* (Wolt/eFood) → `start`,
  on a notification from those apps → `Get Current Location` + `location`, and on *When App is
  Closed* → `end`. Set them to *Run Immediately*.
- **Android — MacroDroid/Automate**: a macro on *Notification Received* from Wolt/eFood → `start`
  + `location`, and one on *Application Closed* → `end`. Grant notification/location access and
  exempt the automation app from battery optimisation.
- GPS is event-based (a point per trigger) rather than continuous; a periodic timer can add
  extra `location` points while working. Both paths write to the same RTDB location node, so the
  dashboard map and GPS-signal indicator treat them identically.

> **Security caveat:** App ID + phone is a weak shared identifier. Use this only for a trusted
> fleet and replace it with a per-driver one-time secret before wider rollout (see
> `API_CONTRACT.md`).

## Operational / security notes

- **App ID pairing is provisional and weak on its own** — anyone who knows a driver's App ID can
  pair and receive tracking tokens. Add a stronger binding (one-time code issued in the Rider
  Garage profile, device approval or attestation) before production reliance.
- The Rider Garage RTDB rules are currently **publicly readable/writable** (the website uses it
  directly from the browser without Firebase Auth). That is acceptable only for demo/testing;
  before real courier data, enable Firebase Auth and tighten rules and store `FIREBASE_DB_SECRET`
  in Vercel project environment variables so the serverless API authenticates to RTDB.
- Work detection (Wolt/eFood package foreground, ongoing notification, recent notification) stays
  entirely on the Android device; notification content is never stored or sent. Package IDs and
  heuristic timing must be validated on real devices with the regional Wolt/eFood courier apps.
