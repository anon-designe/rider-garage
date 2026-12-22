/**
 * CourierTrack hosted backend (serverless route handlers for the Rider Garage Vercel app).
 *
 * Implements the provisional CourierTrack API contract using Firebase Realtime Database as
 * durable storage so it runs 24/7 on Vercel with no PC/laptop involved:
 *   POST /api/auth/login
 *   POST /api/auth/pair        (App ID pairing from the Rider Garage drivers list)
 *   POST /api/auth/auto        (zero-touch device linking to the default courier)
 *   POST /api/auth/refresh
 *   POST /api/tracking/sessions/start
 *   POST /api/tracking/location
 *   POST /api/tracking/sessions/end
 *   GET  /api/tracking/sessions?page=1&page_size=20
 *   POST /api/track/owntracks/:token   (OwnTracks iOS HTTP-mode ingest)
 *   GET  /api/track/owntracks/:token   (tracker URL / token check)
 *   GET  /health
 *
 * Live locations are mirrored to `drivers/{courierId}/location` in the same Realtime Database
 * that the Rider Garage dashboard already reads. No environment variables are required for the
 * default project; override DB URL / secret with COURIERTRACK_FIREBASE_DB_URL (or FIREBASE_DB_URL)
 * and FIREBASE_DB_SECRET when needed.
 */
import crypto from "node:crypto";

const DEFAULT_FIREBASE_DB_URL = "https://rider-garage-default-rtdb.firebaseio.com";
const FIREBASE_DB_URL = (
  process.env.COURIERTRACK_FIREBASE_DB_URL ||
  process.env.FIREBASE_DB_URL ||
  DEFAULT_FIREBASE_DB_URL
)
  .trim()
  .replace(/\/+$/, "");
const FIREBASE_DB_SECRET = (process.env.FIREBASE_DB_SECRET || "").trim();
const FIREBASE_MIRROR_ENABLED = process.env.FIREBASE_MIRROR !== "0";
const ROOT = "couriertrack";
const ACCESS_TTL_SECONDS = Math.max(30, Number(process.env.ACCESS_TOKEN_TTL_SECONDS || 3600));
const REFRESH_TTL_MS =
  Math.max(1, Number(process.env.REFRESH_TOKEN_TTL_DAYS || 30)) * 24 * 60 * 60 * 1000;
const PLATFORMS = new Set(["WOLT", "EFOOD", "OTHER"]);
const MAX_BODY_BYTES = 64 * 1024;

/** Demo couriers seeded on first login/pair (same credentials as the local reference backend). */
const SEED_COURIERS = [
  {
    id: "DRV-001",
    name: "Nikos Papadopoulos",
    email: "courier@couriertrack.local",
    phone: "+306900000001",
    vehicle: "Scooter",
    password: "123456",
  },
  {
    id: "DRV-002",
    name: "Ahmed Hassan",
    email: "ahmed@couriertrack.local",
    phone: "+201000000002",
    vehicle: "Bike",
    password: "123456",
  },
];

// ---------------------------------------------------------------------------
// HTTP helpers
// ---------------------------------------------------------------------------

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Authorization, Content-Type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

class HttpError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...CORS_HEADERS,
    },
  });
}

function fail(status: number, message: string): Response {
  return jsonResponse(status, { success: false, message });
}

function safeEqualSecret(provided: string, expected: string): boolean {
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/**
 * Best-effort in-memory rate limiter. Serverless instances are not shared, so this is a
 * per-instance speed bump against brute-force and scrypt/CPU abuse, not a global quota.
 */
const RATE_LIMIT_WINDOW_MS = 60_000;
const rateLimitBuckets = new Map<string, { count: number; resetAt: number }>();

function enforceRateLimit(request: Request, bucket: string, limit: number): void {
  const forwarded = (request.headers.get("x-forwarded-for") || "").split(",")[0]?.trim() || "";
  const ip = forwarded || request.headers.get("x-real-ip")?.trim() || "unknown";
  const key = `${bucket}:${ip}`;
  const now = Date.now();
  const entry = rateLimitBuckets.get(key);
  if (!entry || entry.resetAt <= now) {
    if (rateLimitBuckets.size >= 5000) {
      for (const [bucketKey, value] of rateLimitBuckets) {
        if (value.resetAt <= now) rateLimitBuckets.delete(bucketKey);
      }
    }
    rateLimitBuckets.set(key, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return;
  }
  entry.count += 1;
  if (entry.count > limit) {
    throw new HttpError(429, "Too many requests. Please try again later.");
  }
}

export function preflight(): Response {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

async function readJson(request: Request): Promise<Record<string, unknown>> {
  const declaredLength = Number(request.headers.get("content-length") || "");
  if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
    throw new HttpError(413, "Request body too large");
  }
  const text = await request.text();
  if (Buffer.byteLength(text, "utf8") > MAX_BODY_BYTES) {
    throw new HttpError(413, "Request body too large");
  }
  const trimmed = text.trim();
  if (!trimmed) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    throw new HttpError(400, "Invalid JSON body");
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new HttpError(400, "JSON object body expected");
  }
  return parsed as Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// Firebase Realtime Database REST storage
// ---------------------------------------------------------------------------

function dbUrl(path: string): string {
  const clean = path.replace(/^\/+/, "");
  const auth = FIREBASE_DB_SECRET ? `?auth=${encodeURIComponent(FIREBASE_DB_SECRET)}` : "";
  return `${FIREBASE_DB_URL}/${clean}.json${auth}`;
}

async function dbRequest(path: string, method: string, body?: unknown): Promise<Response> {
  const response = await fetch(dbUrl(path), {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) {
    throw new Error(`RTDB ${method} ${path} failed with ${response.status}`);
  }
  return response;
}

async function dbGet<T>(path: string): Promise<T | null> {
  const response = await dbRequest(path, "GET");
  if (response.status === 204) return null;
  const text = await response.text();
  if (!text.trim()) return null;
  const parsed = JSON.parse(text) as T | null;
  return parsed ?? null;
}

async function dbPut(path: string, value: unknown): Promise<void> {
  await dbRequest(path, "PUT", value);
}

async function dbPatch(path: string, value: unknown): Promise<void> {
  await dbRequest(path, "PATCH", value);
}

async function dbDelete(path: string): Promise<void> {
  await dbRequest(path, "DELETE");
}

async function dbPush(path: string, value: unknown): Promise<void> {
  await dbRequest(path, "POST", value);
}

function statePath(path: string): string {
  return `${ROOT}/${path.replace(/^\/+/, "")}`;
}

async function stateGet<T>(path: string): Promise<T | null> {
  return dbGet<T>(statePath(path));
}

// ---------------------------------------------------------------------------
// Domain types stored in RTDB
// ---------------------------------------------------------------------------

type StoredUser = {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  vehicle: string | null;
  appId?: string | null;
  passwordHash: string | null;
};

type StoredToken = {
  courierId: string;
  expiresAtMs: number;
};

type StoredLocation = {
  lat: number;
  lng: number;
  accuracy: number;
  updatedAt: number;
  timestampMs: number;
};

type StoredIosTracker = {
  driverId: string;
  label?: string;
  createdAtMs: number;
  lastSeenAtMs?: number;
  lastFixAtMs?: number;
  lastType?: string;
  lastLat?: number;
  lastLon?: number;
};

type StoredSession = {
  id: string;
  courierId: string;
  platform: string;
  deviceId: string;
  startedAtMs: number;
  endedAtMs: number | null;
  distanceMeters: number;
  pointCount: number;
  lastLocation: StoredLocation | null;
};

// ---------------------------------------------------------------------------
// Password and token helpers
// ---------------------------------------------------------------------------

function hashPassword(password: string, salt = crypto.randomBytes(16).toString("hex")): string {
  const derived = crypto.scryptSync(String(password), salt, 32).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

function verifyPassword(password: string, stored: string | null | undefined): boolean {
  const parts = String(stored || "").split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const expected = Buffer.from(parts[2], "hex");
  const actual = crypto.scryptSync(String(password), parts[1], expected.length || 32);
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

/** Used to equalise login timing when the identifier does not match any courier. */
const DUMMY_PASSWORD_HASH = hashPassword("couriertrack-timing-dummy", "00000000000000000000000000000000");

function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function newAccessToken(): string {
  return `at_${crypto.randomBytes(32).toString("base64url")}`;
}

function newRefreshToken(): string {
  return `rt_${crypto.randomBytes(32).toString("base64url")}`;
}

async function issueTokens(user: StoredUser): Promise<{
  access_token: string;
  refresh_token: string;
  token_type: string;
  expires_in: number;
  courier: ReturnType<typeof publicCourier>;
}> {
  const now = Date.now();
  // Tokens are high-entropy random values stored only as SHA-256 hashes in RTDB.
  const accessToken = newAccessToken();
  const refreshToken = newRefreshToken();
  await Promise.all([
    dbPut(statePath(`accessTokens/${hashToken(accessToken)}`), {
      courierId: user.id,
      expiresAtMs: now + ACCESS_TTL_SECONDS * 1000,
    } satisfies StoredToken),
    dbPut(statePath(`refreshTokens/${hashToken(refreshToken)}`), {
      courierId: user.id,
      expiresAtMs: now + REFRESH_TTL_MS,
    } satisfies StoredToken),
  ]);
  return {
    access_token: accessToken,
    refresh_token: refreshToken,
    token_type: "Bearer",
    expires_in: ACCESS_TTL_SECONDS,
    courier: publicCourier(user),
  };
}

function publicCourier(user: StoredUser) {
  return {
    id: user.id,
    name: user.name,
    email: user.email ?? null,
    phone: user.phone ?? null,
    vehicle: user.vehicle ?? null,
    app_id: user.appId || null,
  };
}

// ---------------------------------------------------------------------------
// Seeding and user helpers
// ---------------------------------------------------------------------------

let seedPromise: Promise<void> | null = null;

const SEED_DEMO = process.env.COURIERTRACK_SEED_DEMO === "1";

async function ensureSeeded(): Promise<void> {
  // Demo couriers use well-known passwords ("123456"); never create them unless explicitly enabled.
  if (!SEED_DEMO) return;
  if (!seedPromise) {
    seedPromise = (async () => {
      const existing = await stateGet<Record<string, StoredUser>>("users");
      if (existing && Object.keys(existing).length > 0) return;
      const seeded: Record<string, StoredUser> = {};
      for (const { password, ...courier } of SEED_COURIERS) {
        seeded[courier.id] = {
          ...courier,
          appId: null,
          passwordHash: hashPassword(password),
        };
      }
      await dbPatch(statePath("users"), seeded);
    })().catch((error) => {
      seedPromise = null;
      throw error;
    });
  }
  return seedPromise;
}

async function listUsers(): Promise<StoredUser[]> {
  await ensureSeeded();
  const users = await stateGet<Record<string, StoredUser>>("users");
  if (!users) return [];
  return Object.entries(users).map(([id, user]) => ({
    ...user,
    id: user.id || id,
  }));
}

async function getUser(userId: string): Promise<StoredUser | null> {
  const user = await stateGet<StoredUser>(`users/${encodeURIComponent(userId)}`);
  if (!user) return null;
  return { ...user, id: user.id || userId };
}

function normalizePhone(value: unknown): string {
  return typeof value === "string" ? value.replace(/[\s\-().]/g, "") : "";
}

async function findUserByIdentifier(identifier: string): Promise<StoredUser | null> {
  const raw = typeof identifier === "string" ? identifier.trim() : "";
  if (!raw) return null;
  const lowered = raw.toLowerCase();
  const phone = normalizePhone(raw);
  const users = await listUsers();
  return (
    users.find((user) => (user.email || "").toLowerCase() === lowered) ||
    users.find((user) => normalizePhone(user.phone || "") === phone) ||
    null
  );
}

async function findUserByAppId(appId: string): Promise<StoredUser | null> {
  const wanted = String(appId || "").trim().toLowerCase();
  if (!wanted) return null;
  const users = await listUsers();
  return users.find((user) => String(user.appId || "").trim().toLowerCase() === wanted) || null;
}

type DriverRecord = {
  id: string;
  appId: string;
  name: string;
  phone: string;
};

/** Lists every driver in the Rider Garage `drivers` node (public schema). */
async function listDriversInFirebase(): Promise<DriverRecord[]> {
  if (!FIREBASE_DB_URL) return [];
  let response: Response;
  try {
    response = await fetch(dbUrl("drivers"), {
      cache: "no-store",
      signal: AbortSignal.timeout(6000),
    });
  } catch {
    throw new HttpError(503, "Could not reach the Rider Garage driver list");
  }
  if (!response.ok) throw new HttpError(502, "Rider Garage driver lookup failed");
  const text = await response.text();
  if (!text.trim()) return [];
  let drivers: unknown;
  try {
    drivers = JSON.parse(text);
  } catch {
    return [];
  }
  if (!drivers || typeof drivers !== "object") return [];
  const out: DriverRecord[] = [];
  for (const [id, rawDriver] of Object.entries(drivers as Record<string, unknown>)) {
    if (!rawDriver || typeof rawDriver !== "object") continue;
    const driver = rawDriver as Record<string, unknown>;
    out.push({
      id,
      appId: typeof driver.appId === "string" ? driver.appId.trim() : "",
      name: typeof driver.name === "string" ? driver.name.trim() : "",
      phone: typeof driver.phone === "string" ? driver.phone.trim() : "",
    });
  }
  return out;
}

async function lookupDriverInFirebase(appId: string): Promise<DriverRecord | null> {
  const wanted = appId.trim().toLowerCase();
  if (!wanted) return null;
  const drivers = await listDriversInFirebase();
  return drivers.find((driver) => driver.appId && driver.appId.toLowerCase() === wanted) || null;
}

/** Creates or refreshes the CourierTrack user record for a Rider Garage driver profile. */
async function userForDriver(driver: DriverRecord): Promise<StoredUser> {
  let user = await getUser(driver.id);
  if (!user) {
    user = {
      id: driver.id,
      name: driver.name || driver.id,
      email: null,
      phone: driver.phone || null,
      vehicle: null,
      appId: driver.appId,
      passwordHash: null,
    };
    await dbPut(statePath(`users/${encodeURIComponent(user.id)}`), user);
  } else {
    // Keep the local courier record in sync with the driver profile on the website.
    const changes: Partial<StoredUser> = { appId: driver.appId };
    if (driver.name) changes.name = driver.name;
    if (driver.phone) changes.phone = driver.phone;
    user = { ...user, ...changes };
    await dbPatch(statePath(`users/${encodeURIComponent(user.id)}`), changes);
  }
  return user;
}

// ---------------------------------------------------------------------------
// Authentication
// ---------------------------------------------------------------------------

async function authenticate(request: Request): Promise<StoredUser | Response> {
  const header = request.headers.get("authorization") || "";
  const match = /^Bearer\s+(.+)$/i.exec(header);
  if (!match) return fail(401, "Authentication required");
  const token = match[1].trim();
  const entry = await stateGet<StoredToken>(`accessTokens/${hashToken(token)}`);
  if (!entry) return fail(401, "Invalid or expired access token");
  if (typeof entry.expiresAtMs !== "number" || entry.expiresAtMs <= Date.now()) {
    return fail(401, "Invalid or expired access token");
  }
  const user = await getUser(entry.courierId);
  if (!user) return fail(401, "Unknown courier");
  return user;
}

// ---------------------------------------------------------------------------
// Geo and session helpers
// ---------------------------------------------------------------------------

function isValidCoordinate(latitude: number, longitude: number): boolean {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return false;
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return false;
  if (latitude === 0 && longitude === 0) return false;
  return true;
}

function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const earthRadius = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * earthRadius * Math.asin(Math.min(1, Math.sqrt(a)));
}

function optionalFiniteNumber(value: unknown, fieldName: string): number | null {
  if (value === undefined || value === null || value === "") return null;
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) throw new HttpError(422, `${fieldName} must be a finite number`);
  return num;
}

function sessionToJson(session: StoredSession) {
  const startedAt = new Date(session.startedAtMs).toISOString();
  const endedAt = session.endedAtMs ? new Date(session.endedAtMs).toISOString() : null;
  const durationSeconds = session.endedAtMs
    ? Math.max(0, Math.round((session.endedAtMs - session.startedAtMs) / 1000))
    : null;
  return {
    session_id: session.id,
    courier_id: session.courierId,
    platform: session.platform,
    started_at: startedAt,
    ended_at: endedAt,
    duration_seconds: durationSeconds,
    distance_meters: Number((session.distanceMeters || 0).toFixed(2)),
    point_count: session.pointCount || 0,
    status: session.endedAtMs ? "completed" : "active",
  };
}

async function mirrorLocation(courierId: string, location: Record<string, unknown>): Promise<void> {
  if (!FIREBASE_MIRROR_ENABLED || !FIREBASE_DB_URL) return;
  const auth = FIREBASE_DB_SECRET ? `?auth=${encodeURIComponent(FIREBASE_DB_SECRET)}` : "";
  const url = `${FIREBASE_DB_URL}/drivers/${encodeURIComponent(courierId)}/location.json${auth}`;
  try {
    const response = await fetch(url, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(location),
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) {
      console.warn(`[mirror] RTDB responded ${response.status} for ${courierId}`);
    }
  } catch (error) {
    console.warn(`[mirror] RTDB update failed for ${courierId}: ${String(error)}`);
  }
}

function handleError(error: unknown): Response {
  if (error instanceof HttpError) return fail(error.status, error.message);
  console.error("[couriertrack] Unhandled error:", error);
  return fail(500, "Internal server error");
}

// ---------------------------------------------------------------------------
// Route handlers
// ---------------------------------------------------------------------------

export async function handleHealth(): Promise<Response> {
  return jsonResponse(200, {
    ok: true,
    service: "couriertrack-backend",
    runtime: "vercel-serverless",
    time: new Date().toISOString(),
    firebaseMirror: FIREBASE_MIRROR_ENABLED,
  });
}

export async function handleLogin(request: Request): Promise<Response> {
  try {
    enforceRateLimit(request, "auth-login", 20);
    const body = await readJson(request);
    const identifier =
      (typeof body.email === "string" && body.email.trim()) ||
      (typeof body.phone === "string" && body.phone.trim()) ||
      "";
    const password = typeof body.password === "string" ? body.password : "";
    if (!identifier || !password) {
      return fail(400, "Email/phone and password are required");
    }
    const user = await findUserByIdentifier(identifier);
    if (!user) {
      verifyPassword(password, DUMMY_PASSWORD_HASH);
      return fail(401, "Invalid credentials");
    }
    if (!verifyPassword(password, user.passwordHash)) {
      return fail(401, "Invalid credentials");
    }
    return jsonResponse(200, { success: true, data: await issueTokens(user) });
  } catch (error) {
    return handleError(error);
  }
}

export async function handlePair(request: Request): Promise<Response> {
  try {
    enforceRateLimit(request, "auth-pair", 30);
    const body = await readJson(request);
    const pairSecret = (process.env.COURIERTRACK_PAIR_SECRET || "").trim();
    if (pairSecret) {
      const provided = (request.headers.get("x-couriertrack-pair-secret") || "").trim();
      if (!provided || !safeEqualSecret(provided, pairSecret)) {
        return fail(401, "Pairing secret is required");
      }
    }
    const raw = body.app_id ?? body.appId;
    const appId =
      typeof raw === "string" || typeof raw === "number" ? String(raw).trim() : "";
    if (!appId) return fail(422, "app_id is required");
    if (!/^[A-Za-z0-9._-]{2,40}$/.test(appId)) return fail(422, "app_id is invalid");

    // Cached pairing (or a local driver with an appId) wins so repeat pairing keeps working.
    let user = await findUserByAppId(appId);
    if (!user) {
      const driver = await lookupDriverInFirebase(appId);
      if (!driver) return fail(404, "No driver found with this App ID");
      user = await userForDriver(driver);
    }
    return jsonResponse(200, { success: true, data: await issueTokens(user) });
  } catch (error) {
    return handleError(error);
  }
}

/**
 * Zero-touch linking: identifies this device by its stable device id and links it to the
 * courier configured as the auto-link default. No App ID, email or password is needed.
 *
 * Resolution order:
 *  1. A stored device binding (`couriertrack/devices/{deviceId}`) wins.
 *  2. COURIERTRACK_AUTO_COURIER_ID (env) picks an explicit driver id from the drivers list.
 *  3. With exactly one Rider Garage driver configured, that driver is used automatically.
 */
export async function handleAutoLink(request: Request): Promise<Response> {
  try {
    enforceRateLimit(request, "auth-auto", 30);
    const body = await readJson(request);
    const autoSecret = (process.env.COURIERTRACK_AUTO_SECRET || "").trim();
    if (autoSecret) {
      const provided = (request.headers.get("x-couriertrack-auto-secret") || "").trim();
      if (!provided || !safeEqualSecret(provided, autoSecret)) {
        return fail(401, "Auto-link secret is required");
      }
    }
    const rawDevice = body.device_id ?? body.deviceId;
    const deviceId = typeof rawDevice === "string" ? rawDevice.trim() : "";

    if (deviceId) {
      const mappedCourierId = await stateGet<string>(`devices/${encodeURIComponent(deviceId)}`);
      if (mappedCourierId) {
        const mappedUser = await getUser(mappedCourierId);
        if (mappedUser) {
          return jsonResponse(200, { success: true, data: await issueTokens(mappedUser) });
        }
      }
    }

    let driver: DriverRecord | null = null;
    const configured = (process.env.COURIERTRACK_AUTO_COURIER_ID || "").trim();
    if (configured) {
      const drivers = await listDriversInFirebase();
      driver = drivers.find((candidate) => candidate.id === configured) || null;
      if (!driver) {
        return fail(404, `COURIERTRACK_AUTO_COURIER_ID "${configured}" does not match any Rider Garage driver`);
      }
    } else {
      const drivers = await listDriversInFirebase();
      if (drivers.length === 0) {
        return fail(404, "No drivers configured in Rider Garage");
      }
      if (drivers.length > 1) {
        return fail(409, "Multiple drivers configured; set COURIERTRACK_AUTO_COURIER_ID to choose the default courier");
      }
      driver = drivers[0];
    }

    const user = await userForDriver(driver);
    if (deviceId) {
      await dbPut(statePath(`devices/${encodeURIComponent(deviceId)}`), user.id);
    }
    return jsonResponse(200, { success: true, data: await issueTokens(user) });
  } catch (error) {
    return handleError(error);
  }
}

export async function handleRefresh(request: Request): Promise<Response> {
  try {
    enforceRateLimit(request, "auth-refresh", 60);
    const body = await readJson(request);
    const refreshToken = typeof body.refresh_token === "string" ? body.refresh_token.trim() : "";
    if (!refreshToken) return fail(400, "refresh_token is required");
    const key = hashToken(refreshToken);
    const entry = await stateGet<StoredToken>(`refreshTokens/${key}`);
    if (!entry) return fail(401, "Invalid refresh token");
    if (typeof entry.expiresAtMs !== "number" || entry.expiresAtMs <= Date.now()) {
      await dbDelete(statePath(`refreshTokens/${key}`));
      return fail(401, "Refresh token expired");
    }
    const user = await getUser(entry.courierId);
    if (!user) {
      await dbDelete(statePath(`refreshTokens/${key}`));
      return fail(401, "Unknown courier");
    }
    // Rotate the refresh token on every use.
    await dbDelete(statePath(`refreshTokens/${key}`));
    return jsonResponse(200, { success: true, data: await issueTokens(user) });
  } catch (error) {
    return handleError(error);
  }
}

export async function handleStartSession(request: Request): Promise<Response> {
  try {
    const user = await authenticate(request);
    if (user instanceof Response) return user;
    const body = await readJson(request);
    const platform =
      typeof body.platform === "string" ? body.platform.trim().toUpperCase() : "";
    if (!PLATFORMS.has(platform)) {
      return fail(422, "platform must be one of WOLT, EFOOD, OTHER");
    }
    const deviceId = typeof body.device_id === "string" ? body.device_id.trim() : "";
    if (!deviceId) return fail(422, "device_id is required");

    const activeId = await stateGet<string>(`activeSessions/${encodeURIComponent(user.id)}`);
    if (activeId) {
      const active = await stateGet<StoredSession>(
        `sessions/${encodeURIComponent(activeId)}`,
      );
      if (active && !active.endedAtMs) {
        return fail(409, "A tracking session is already active");
      }
    }

    const now = Date.now();
    const session: StoredSession = {
      id: `ses_${crypto.randomUUID()}`,
      courierId: user.id,
      platform,
      deviceId,
      startedAtMs: now,
      endedAtMs: null,
      distanceMeters: 0,
      pointCount: 0,
      lastLocation: null,
    };
    await dbPut(statePath(`sessions/${session.id}`), session);
    await dbPatch(statePath(`courierSessionIds/${encodeURIComponent(user.id)}`), {
      [session.id]: session.startedAtMs,
    });
    await dbPut(statePath(`activeSessions/${encodeURIComponent(user.id)}`), session.id);
    return jsonResponse(200, {
      success: true,
      data: {
        session_id: session.id,
        courier_id: user.id,
        platform: session.platform,
        started_at: new Date(session.startedAtMs).toISOString(),
      },
    });
  } catch (error) {
    return handleError(error);
  }
}

export async function handleLocation(request: Request): Promise<Response> {
  try {
    const user = await authenticate(request);
    if (user instanceof Response) return user;
    const body = await readJson(request);

    if (body.courier_id !== undefined && body.courier_id !== null && body.courier_id !== "") {
      if (String(body.courier_id) !== user.id) {
        return fail(403, "courier_id does not match the authenticated courier");
      }
    }
    const sessionId = typeof body.session_id === "string" ? body.session_id.trim() : "";
    if (!sessionId) return fail(422, "session_id is required");

    const session = await stateGet<StoredSession>(
      `sessions/${encodeURIComponent(sessionId)}`,
    );
    if (!session) return fail(410, "Session is not active");
    if (session.courierId !== user.id) {
      return fail(403, "Session does not belong to this courier");
    }
    if (session.endedAtMs) return fail(410, "Session has already ended");

    const latitude = Number(body.latitude);
    const longitude = Number(body.longitude);
    if (
      typeof body.latitude !== "number" ||
      typeof body.longitude !== "number" ||
      !isValidCoordinate(latitude, longitude)
    ) {
      return fail(422, "Invalid latitude/longitude");
    }
    const accuracy = optionalFiniteNumber(body.accuracy, "accuracy");
    if (accuracy === null || accuracy <= 0) {
      return fail(422, "accuracy must be a positive number");
    }
    const speed = optionalFiniteNumber(body.speed, "speed");
    const bearing = optionalFiniteNumber(body.bearing, "bearing");
    const altitude = optionalFiniteNumber(body.altitude, "altitude");

    const nowMs = Date.now();
    let timestampMs = nowMs;
    if (typeof body.timestamp === "string" && body.timestamp.trim()) {
      const parsed = Date.parse(body.timestamp);
      if (Number.isFinite(parsed)) timestampMs = parsed;
    }

    const previous = session.lastLocation;
    const delta = previous ? haversineMeters(previous.lat, previous.lng, latitude, longitude) : 0;
    const distanceMeters = Number(((session.distanceMeters || 0) + delta).toFixed(2));
    const pointCount = (session.pointCount || 0) + 1;
    const lastLocation: StoredLocation = {
      lat: latitude,
      lng: longitude,
      accuracy,
      updatedAt: nowMs,
      timestampMs,
    };

    const point: Record<string, unknown> = {
      lat: latitude,
      lng: longitude,
      accuracy,
      timestampMs,
      receivedAtMs: nowMs,
    };
    if (speed !== null) point.speed = speed;
    if (bearing !== null) point.bearing = bearing;
    if (altitude !== null) point.altitude = altitude;

    await Promise.all([
      dbPatch(statePath(`sessions/${encodeURIComponent(sessionId)}`), {
        distanceMeters,
        pointCount,
        lastLocation,
      }),
      dbPush(statePath(`locations/${encodeURIComponent(sessionId)}`), point),
    ]);

    const mirrorPayload: Record<string, unknown> = {
      lat: latitude,
      lng: longitude,
      updatedAt: nowMs,
      accuracy,
    };
    if (speed !== null) mirrorPayload.speed = speed;
    if (bearing !== null) mirrorPayload.heading = bearing;
    await mirrorLocation(user.id, mirrorPayload);

    return jsonResponse(200, {
      success: true,
      data: {
        accepted: true,
        session_id: session.id,
        point_count: pointCount,
        distance_meters: distanceMeters,
      },
    });
  } catch (error) {
    return handleError(error);
  }
}

export async function handleEndSession(request: Request): Promise<Response> {
  try {
    const user = await authenticate(request);
    if (user instanceof Response) return user;
    const body = await readJson(request);
    const sessionId = typeof body.session_id === "string" ? body.session_id.trim() : "";
    if (!sessionId) return fail(422, "session_id is required");

    const session = await stateGet<StoredSession>(
      `sessions/${encodeURIComponent(sessionId)}`,
    );
    if (!session) return fail(404, "Session not found");
    if (session.courierId !== user.id) {
      return fail(403, "Session does not belong to this courier");
    }
    if (session.endedAtMs) return fail(410, "Session has already ended");

    const endedAtMs = Date.now();
    session.endedAtMs = endedAtMs;
    await dbPatch(statePath(`sessions/${encodeURIComponent(sessionId)}`), { endedAtMs });
    const activeId = await stateGet<string>(`activeSessions/${encodeURIComponent(user.id)}`);
    if (activeId === sessionId) {
      await dbDelete(statePath(`activeSessions/${encodeURIComponent(user.id)}`));
    }
    const json = sessionToJson(session);
    return jsonResponse(200, {
      success: true,
      data: {
        session_id: session.id,
        ended_at: json.ended_at,
        duration_seconds: json.duration_seconds,
        distance_meters: json.distance_meters,
      },
    });
  } catch (error) {
    return handleError(error);
  }
}

export async function handleListSessions(request: Request): Promise<Response> {
  try {
    const user = await authenticate(request);
    if (user instanceof Response) return user;
    const url = new URL(request.url);
    const rawPage = Number.parseInt(url.searchParams.get("page") || "1", 10);
    const rawSize = Number.parseInt(url.searchParams.get("page_size") || "20", 10);
    const page = Number.isFinite(rawPage) && rawPage > 0 ? rawPage : 1;
    const pageSize = Number.isFinite(rawSize) ? Math.min(100, Math.max(1, rawSize)) : 20;

    const index =
      (await stateGet<Record<string, number>>(
        `courierSessionIds/${encodeURIComponent(user.id)}`,
      )) || {};
    const ordered = Object.entries(index).sort((a, b) => Number(b[1]) - Number(a[1]));
    const total = ordered.length;
    const offset = (page - 1) * pageSize;
    const pageIds = ordered.slice(offset, offset + pageSize).map(([id]) => id);
    const sessions = await Promise.all(
      pageIds.map((id) => stateGet<StoredSession>(`sessions/${encodeURIComponent(id)}`)),
    );
    const items = sessions.filter((s): s is StoredSession => s !== null).map(sessionToJson);
    return jsonResponse(200, {
      success: true,
      data: {
        items,
        page,
        page_size: pageSize,
        total,
        has_more: offset + items.length < total,
      },
    });
  } catch (error) {
    return handleError(error);
  }
}

// ---------------------------------------------------------------------------
// OwnTracks (iOS) HTTP-mode ingest
// ---------------------------------------------------------------------------

function readFiniteNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/** Parses OwnTracks `tst` (epoch seconds, epoch ms, numeric string or ISO date) into epoch ms. */
function parseTimestampMs(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value < 1e12 ? value * 1000 : value;
  }
  if (typeof value === "string" && value.trim() !== "") {
    const trimmed = value.trim();
    if (/^\d+$/.test(trimmed)) {
      const numeric = Number(trimmed);
      return numeric < 1e12 ? numeric * 1000 : numeric;
    }
    const parsed = Date.parse(trimmed);
    return Number.isNaN(parsed) ? null : parsed;
  }
  return null;
}

async function findIosTracker(
  token: string,
): Promise<{ entry: StoredIosTracker; tokenHash: string } | null> {
  const clean = String(token || "").trim();
  if (!clean || clean.length > 200) return null;
  const tokenHash = hashToken(clean);
  const entry = await stateGet<StoredIosTracker>(`iosTrackers/${tokenHash}`);
  if (!entry || typeof entry !== "object") return null;
  if (typeof entry.driverId !== "string" || !entry.driverId.trim()) return null;
  return { entry, tokenHash };
}

async function touchIosTracker(
  tokenHash: string,
  changes: Partial<StoredIosTracker>,
): Promise<void> {
  try {
    await dbPatch(statePath(`iosTrackers/${tokenHash}`), changes);
  } catch (error) {
    // A failed metadata update must never reject an otherwise accepted GPS fix.
    console.warn(`[owntracks] tracker metadata update failed: ${String(error)}`);
  }
}

/**
 * POST /api/track/owntracks/:token
 *
 * Accepts OwnTracks HTTP-mode payloads (JSON body) and mirrors the location into
 * `drivers/{driverId}/location` — the same node the Rider Garage map already reads.
 * The token itself is never stored; only its SHA-256 hash (the registry key) is.
 */
export async function handleOwnTracksIngest(
  request: Request,
  token: string,
): Promise<Response> {
  try {
    enforceRateLimit(request, "owntracks-ingest", 240);
    const tracker = await findIosTracker(token);
    if (!tracker) return fail(401, "Invalid tracker token");
    const { entry, tokenHash } = tracker;
    const driverId = entry.driverId.trim();

    const body = await readJson(request);
    const rawType = typeof body._type === "string" ? body._type.trim().toLowerCase() : "";
    const type = (rawType || "location").slice(0, 32);
    const nowMs = Date.now();

    if (type !== "location") {
      // OwnTracks sends lifecycle events (lwt, transition, steps, cmd, ...). Acknowledge them
      // with 200 so the app does not retry; only location fixes update the map.
      if (type === "encrypted") {
        return fail(422, "Encrypted OwnTracks payloads are not supported");
      }
      await touchIosTracker(tokenHash, { lastSeenAtMs: nowMs, lastType: type });
      return jsonResponse(200, { success: true, accepted: false, ignored: true, type });
    }

    const driver = await dbGet<Record<string, unknown>>(
      `drivers/${encodeURIComponent(driverId)}`,
    );
    if (!driver) return fail(404, "Driver not found for this tracker");

    const lat = readFiniteNumber(body.lat ?? body.latitude);
    const lon = readFiniteNumber(body.lon ?? body.lng ?? body.longitude);
    if (lat === null || lon === null || !isValidCoordinate(lat, lon)) {
      return fail(422, "Invalid latitude/longitude");
    }

    const accRaw = readFiniteNumber(body.acc ?? body.accuracy);
    const accuracy = accRaw !== null && accRaw > 0 ? accRaw : null;

    // OwnTracks reports velocity in km/h; the map schema stores speed in m/s.
    const velRaw = readFiniteNumber(body.vel ?? body.speed);
    const speedMs = velRaw !== null && velRaw >= 0 ? Number((velRaw / 3.6).toFixed(2)) : null;

    const cogRaw = readFiniteNumber(body.cog ?? body.heading ?? body.bearing);
    const heading = cogRaw !== null ? cogRaw : null;

    const parsedFixMs = parseTimestampMs(body.tst ?? body.timestamp);
    let updatedAt = parsedFixMs !== null && parsedFixMs > 0 ? parsedFixMs : nowMs;
    if (updatedAt > nowMs + 5 * 60 * 1000) updatedAt = nowMs;

    // Never overwrite a newer mirrored fix with a delayed / out-of-order OwnTracks point.
    const existing = await dbGet<Record<string, unknown>>(
      `drivers/${encodeURIComponent(driverId)}/location`,
    ).catch(() => null);
    const existingMs = parseTimestampMs(
      existing?.updatedAt ?? existing?.updated_at ?? existing?.timestamp,
    );
    if (existingMs !== null && existingMs > updatedAt) {
      await touchIosTracker(tokenHash, {
        lastSeenAtMs: nowMs,
        lastType: "location",
        lastFixAtMs: existingMs,
      });
      return jsonResponse(200, {
        success: true,
        accepted: true,
        mirrored: false,
        stale: true,
        driver_id: driverId,
        fix_time: new Date(updatedAt).toISOString(),
      });
    }

    const location: Record<string, unknown> = {
      lat,
      lng: lon,
      updatedAt,
    };
    if (accuracy !== null) location.accuracy = accuracy;
    if (speedMs !== null) location.speed = speedMs;
    if (heading !== null) location.heading = heading;

    await mirrorLocation(driverId, location);
    await touchIosTracker(tokenHash, {
      lastSeenAtMs: nowMs,
      lastFixAtMs: updatedAt,
      lastType: "location",
      lastLat: lat,
      lastLon: lon,
    });

    return jsonResponse(200, {
      success: true,
      accepted: true,
      mirrored: FIREBASE_MIRROR_ENABLED,
      stale: false,
      driver_id: driverId,
      location: {
        lat,
        lng: lon,
        updated_at: new Date(updatedAt).toISOString(),
        ...(accuracy !== null ? { accuracy } : {}),
        ...(speedMs !== null ? { speed: speedMs } : {}),
        ...(heading !== null ? { heading } : {}),
      },
    });
  } catch (error) {
    return handleError(error);
  }
}

/** GET /api/track/owntracks/:token — verifies a tracker URL/token and shows its status. */
export async function handleOwnTracksInfo(token: string): Promise<Response> {
  try {
    const tracker = await findIosTracker(token);
    if (!tracker) return fail(401, "Invalid tracker token");
    const { entry } = tracker;
    const driverId = entry.driverId.trim();
    const driver = await dbGet<Record<string, unknown>>(
      `drivers/${encodeURIComponent(driverId)}`,
    ).catch(() => null);
    return jsonResponse(200, {
      success: true,
      service: "owntracks-ingest",
      driver: {
        id: driverId,
        name: typeof driver?.name === "string" && driver.name ? driver.name : driverId,
      },
      label: entry.label || null,
      created_at:
        typeof entry.createdAtMs === "number" ? new Date(entry.createdAtMs).toISOString() : null,
      last_seen_at:
        typeof entry.lastSeenAtMs === "number" ? new Date(entry.lastSeenAtMs).toISOString() : null,
      last_fix_at:
        typeof entry.lastFixAtMs === "number" ? new Date(entry.lastFixAtMs).toISOString() : null,
      last_type: entry.lastType || null,
    });
  } catch (error) {
    return handleError(error);
  }
}
