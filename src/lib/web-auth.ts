/**
 * Server-side authentication helpers for the Rider Garage web dashboard.
 *
 * - Verifies credentials on the server (no password hashes sent to the browser
 *   for login).
 * - Uses HttpOnly, SameSite=Lax session cookies backed by hashed session tokens
 *   stored in Firebase Realtime Database.
 * - Uses PBKDF2-SHA256 password hashing (with transparent upgrade from legacy
 *   salted SHA-256 / plain-text records).
 * - Persists failed-login counters in RTDB so lockouts work across serverless
 *   instances.
 */
import crypto from "node:crypto";

const DEFAULT_DB_URL = "https://rider-garage-default-rtdb.firebaseio.com";
const DB_URL = (
  process.env.COURIERTRACK_FIREBASE_DB_URL ||
  process.env.FIREBASE_DB_URL ||
  DEFAULT_DB_URL
)
  .trim()
  .replace(/\/+$/, "");
const DB_SECRET = (process.env.FIREBASE_DB_SECRET || "").trim();

export const SESSION_COOKIE = "rg_session";
const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const REMEMBER_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const MAX_ATTEMPTS = 5;
const LOCKOUT_MS = 15 * 60 * 1000;
const MAX_BODY_BYTES = 16 * 1024;

const PBKDF2_PREFIX = "pbkdf2-sha256";
const PBKDF2_ITERATIONS = 210_000;
const PBKDF2_KEY_BYTES = 32;

export type StoredUser = {
  name: string;
  username: string;
  password: string;
  email: string;
  phone: string;
  role: string;
  garageId?: string;
  customPermissions?: Record<string, boolean> | null;
};

export type PublicUser = Omit<StoredUser, "password"> & { id: string };

type StoredSession = {
  userId: string;
  createdAtMs: number;
  expiresAtMs: number;
};

// ---------------------------------------------------------------------------
// RTDB REST helpers
// ---------------------------------------------------------------------------

function dbUrl(path: string): string {
  const clean = path.replace(/^\/+/, "").split("/").map(encodeURIComponent).join("/");
  const auth = DB_SECRET ? `?auth=${encodeURIComponent(DB_SECRET)}` : "";
  return `${DB_URL}/${clean}.json${auth}`;
}

async function dbRequest(path: string, method: string, body?: unknown): Promise<Response> {
  return fetch(dbUrl(path), {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
}

async function dbGet<T>(path: string): Promise<T | null> {
  const response = await dbRequest(path, "GET");
  if (response.status === 204) return null;
  if (!response.ok) throw new Error(`Database read failed (${response.status})`);
  return (await response.json()) as T | null;
}

async function dbPut(path: string, value: unknown): Promise<void> {
  const response = await dbRequest(path, "PUT", value);
  if (!response.ok) throw new Error(`Database write failed (${response.status})`);
}

async function dbPatch(path: string, value: unknown): Promise<void> {
  const response = await dbRequest(path, "PATCH", value);
  if (!response.ok) throw new Error(`Database update failed (${response.status})`);
}

async function dbDelete(path: string): Promise<void> {
  const response = await dbRequest(path, "DELETE");
  if (!response.ok && response.status !== 404) {
    throw new Error(`Database delete failed (${response.status})`);
  }
}

// ---------------------------------------------------------------------------
// HTTP helpers
// ---------------------------------------------------------------------------

function json(body: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...extraHeaders,
    },
  });
}

export function fail(status: number, message: string): Response {
  return json({ success: false, message }, status);
}

async function readJson(request: Request): Promise<Record<string, unknown>> {
  const text = await request.text();
  if (Buffer.byteLength(text, "utf8") > MAX_BODY_BYTES) {
    throw new HttpError(413, "Request body too large");
  }
  if (!text.trim()) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new HttpError(400, "Invalid JSON body");
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new HttpError(400, "JSON object body expected");
  }
  return parsed as Record<string, unknown>;
}

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function handleError(error: unknown): Response {
  if (error instanceof HttpError) return fail(error.status, error.message);
  console.error("web-auth error:", error);
  return fail(500, "Server error. Please try again.");
}

function getClientIp(request: Request): string {
  const forwarded = (request.headers.get("x-forwarded-for") || "").split(",")[0]?.trim() || "";
  return forwarded || request.headers.get("x-real-ip")?.trim() || "unknown";
}

function parseCookies(request: Request): Record<string, string> {
  const header = request.headers.get("cookie") || "";
  const result: Record<string, string> = {};
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx < 0) continue;
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(value);
      } catch {
        result[key] = value;
      }
    }
  }
  return result;
}

function isSecureRequest(request: Request): boolean {
  if (process.env.NODE_ENV === "production") return true;
  const proto = request.headers.get("x-forwarded-proto");
  return proto === "https" || request.url.startsWith("https://");
}

function sessionCookie(request: Request, token: string, maxAgeSeconds: number | null): string {
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
  ];
  if (maxAgeSeconds !== null) parts.push(`Max-Age=${maxAgeSeconds}`);
  if (isSecureRequest(request)) parts.push("Secure");
  return parts.join("; ");
}

// ---------------------------------------------------------------------------
// Password hashing / verification (Node crypto)
// ---------------------------------------------------------------------------

function safeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
}

function hashPasswordServer(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto
    .pbkdf2Sync(password, Buffer.from(salt, "hex"), PBKDF2_ITERATIONS, PBKDF2_KEY_BYTES, "sha256")
    .toString("hex");
  return `${PBKDF2_PREFIX}$${PBKDF2_ITERATIONS}$${salt}$${derived}`;
}

function isPbkdf2Hash(stored: string): boolean {
  return /^pbkdf2-sha256\$\d+\$[0-9a-f]{32}\$[0-9a-f]{64}$/i.test(stored);
}

function isLegacySha256Hash(stored: string): boolean {
  return /^[0-9a-f]{32}:[0-9a-f]{64}$/.test(stored);
}

function verifyPasswordServer(password: string, stored: string): boolean {
  if (isPbkdf2Hash(stored)) {
    const [prefix, iterationsRaw, salt, hash] = stored.split("$");
    const iterations = Number(iterationsRaw);
    if (prefix !== PBKDF2_PREFIX || !Number.isInteger(iterations) || iterations < 10_000) return false;
    const derived = crypto
      .pbkdf2Sync(password, Buffer.from(salt, "hex"), iterations, PBKDF2_KEY_BYTES, "sha256")
      .toString("hex");
    return safeEqualStrings(derived, hash);
  }
  if (isLegacySha256Hash(stored)) {
    const [salt, hash] = stored.split(":");
    const derived = crypto.createHash("sha256").update(password + salt, "utf8").digest("hex");
    return safeEqualStrings(derived, hash);
  }
  // Legacy plain-text record; still support for migration.
  return safeEqualStrings(password, stored);
}

function needsPasswordRehash(stored: string): boolean {
  return !stored.startsWith(`${PBKDF2_PREFIX}$${PBKDF2_ITERATIONS}$`);
}

// ---------------------------------------------------------------------------
// Durable failed-attempt lockouts
// ---------------------------------------------------------------------------

function attemptKey(raw: string): string {
  return crypto.createHash("sha256").update(raw, "utf8").digest("hex");
}

type AttemptRecord = { count?: number; lockedUntilMs?: number };

async function checkLockout(bucket: string, identity: string): Promise<number> {
  const key = attemptKey(`${bucket}:${identity}`);
  const record = await dbGet<AttemptRecord>(`couriertrack/webAuthAttempts/${key}`);
  if (!record) return 0;
  const lockedUntil = Number(record.lockedUntilMs || 0);
  const remaining = lockedUntil - Date.now();
  if (remaining > 0) return remaining;
  if (lockedUntil > 0) {
    // Lockout expired; clear it lazily.
    await dbDelete(`couriertrack/webAuthAttempts/${key}`).catch(() => undefined);
  }
  return 0;
}

async function recordFailure(bucket: string, identity: string): Promise<number> {
  const key = attemptKey(`${bucket}:${identity}`);
  const record = await dbGet<AttemptRecord>(`couriertrack/webAuthAttempts/${key}`);
  const now = Date.now();
  const count = (Number(record?.count) || 0) + 1;
  if (count >= MAX_ATTEMPTS) {
    await dbPut(`couriertrack/webAuthAttempts/${key}`, {
      count,
      lockedUntilMs: now + LOCKOUT_MS,
      updatedAtMs: now,
    });
    return LOCKOUT_MS;
  }
  await dbPut(`couriertrack/webAuthAttempts/${key}`, { count, updatedAtMs: now });
  return 0;
}

async function clearAttempts(bucket: string, identity: string): Promise<void> {
  const key = attemptKey(`${bucket}:${identity}`);
  await dbDelete(`couriertrack/webAuthAttempts/${key}`).catch(() => undefined);
}

function lockoutMessage(ms: number): string {
  const minutes = Math.max(1, Math.ceil(ms / 60_000));
  return `Too many failed attempts. Please try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`;
}

// ---------------------------------------------------------------------------
// Sessions
// ---------------------------------------------------------------------------

function tokenHash(token: string): string {
  return crypto.createHash("sha256").update(token, "utf8").digest("hex");
}

function createSessionToken(): string {
  return crypto.randomBytes(32).toString("base64url");
}

async function issueSession(
  request: Request,
  userId: string,
  rememberMe: boolean,
): Promise<{ token: string; maxAgeSeconds: number }> {
  const token = createSessionToken();
  const now = Date.now();
  const ttl = rememberMe ? REMEMBER_TTL_MS : SESSION_TTL_MS;
  const session: StoredSession = {
    userId,
    createdAtMs: now,
    expiresAtMs: now + ttl,
  };
  await dbPut(`couriertrack/webSessions/${tokenHash(token)}`, session);
  return { token, maxAgeSeconds: rememberMe ? Math.floor(ttl / 1000) : Math.floor(ttl / 1000) };
}

function publicUser(id: string, user: StoredUser): PublicUser {
  return {
    id,
    name: user.name,
    username: user.username,
    email: user.email,
    phone: user.phone,
    role: user.role,
    garageId: user.garageId,
    customPermissions: user.customPermissions ?? null,
  };
}

export async function readSessionUser(request: Request): Promise<{
  userId: string;
  token: string;
  user: PublicUser;
} | null> {
  const token = parseCookies(request)[SESSION_COOKIE];
  if (!token) return null;
  const hash = tokenHash(token);
  const session = await dbGet<StoredSession>(`couriertrack/webSessions/${hash}`);
  if (!session || !session.userId) return null;
  if (Number(session.expiresAtMs || 0) <= Date.now()) {
    await dbDelete(`couriertrack/webSessions/${hash}`).catch(() => undefined);
    return null;
  }
  const stored = await dbGet<StoredUser>(`users/${session.userId}`);
  if (!stored) {
    await dbDelete(`couriertrack/webSessions/${hash}`).catch(() => undefined);
    return null;
  }
  return { userId: session.userId, token, user: publicUser(session.userId, stored) };
}

async function responseWithSession(
  request: Request,
  userId: string,
  user: StoredUser,
  rememberMe: boolean,
): Promise<Response> {
  const { token, maxAgeSeconds } = await issueSession(request, userId, rememberMe);
  const cookie = sessionCookie(request, token, maxAgeSeconds);
  return json(
    { success: true, user: publicUser(userId, user) },
    200,
    { "Set-Cookie": cookie },
  );
}

// ---------------------------------------------------------------------------
// Route handlers
// ---------------------------------------------------------------------------

export async function handleSetupStatus(): Promise<Response> {
  try {
    const users = await dbGet<Record<string, StoredUser>>("users");
    const needsSetup = !users || Object.keys(users).length === 0;
    return json({ success: true, needsSetup });
  } catch (error) {
    return handleError(error);
  }
}

export async function handleSetup(request: Request): Promise<Response> {
  try {
    const body = await readJson(request);
    const users = await dbGet<Record<string, StoredUser>>("users");
    if (users && Object.keys(users).length > 0) {
      return fail(409, "Setup has already been completed");
    }

    const name = typeof body.name === "string" ? body.name.trim() : "";
    const username = typeof body.username === "string" ? body.username.trim() : "";
    const email = typeof body.email === "string" ? body.email.trim() : "";
    const phone = typeof body.phone === "string" ? body.phone.trim() : "";
    const password = typeof body.password === "string" ? body.password : "";

    if (name.length < 2 || name.length > 80) return fail(400, "Name must be between 2 and 80 characters");
    if (!/^[a-zA-Z0-9._-]{3,32}$/.test(username)) {
      return fail(400, "Username must be 3–32 characters (letters, numbers, dot, dash, underscore)");
    }
    if (password.length < 8) return fail(400, "Password must be at least 8 characters");
    if (password.length > 128) return fail(400, "Password is too long");

    const id = "USR-001";
    const admin: StoredUser = {
      name,
      username,
      password: hashPasswordServer(password),
      email,
      phone,
      role: "admin",
    };
    await dbPut(`users/${id}`, admin);
    return responseWithSession(request, id, admin, true);
  } catch (error) {
    return handleError(error);
  }
}

export async function handleLogin(request: Request): Promise<Response> {
  try {
    const body = await readJson(request);
    const username = typeof body.username === "string" ? body.username.trim() : "";
    const password = typeof body.password === "string" ? body.password : "";
    const rememberMe = body.rememberMe === true;

    if (!username || !password) return fail(400, "Username and password are required");

    const identity = `${getClientIp(request)}|${username.toLowerCase()}`;
    const lockedMs = await checkLockout("login", identity);
    if (lockedMs > 0) return fail(429, lockoutMessage(lockedMs));

    const users = (await dbGet<Record<string, StoredUser>>("users")) || {};
    const entry = Object.entries(users).find(
      ([, user]) => typeof user?.username === "string" && user.username.toLowerCase() === username.toLowerCase(),
    );

    if (!entry) {
      const remaining = await recordFailure("login", identity);
      if (remaining > 0) return fail(429, lockoutMessage(remaining));
      return fail(401, "Invalid username or password");
    }

    const [userId, user] = entry;
    const valid = typeof user.password === "string" && verifyPasswordServer(password, user.password);
    if (!valid) {
      const remaining = await recordFailure("login", identity);
      if (remaining > 0) return fail(429, lockoutMessage(remaining));
      return fail(401, "Invalid username or password");
    }

    await clearAttempts("login", identity);

    // Transparently upgrade outdated hashes (legacy SHA-256 or plain text).
    if (needsPasswordRehash(user.password)) {
      const upgraded = hashPasswordServer(password);
      await dbPatch(`users/${userId}`, { password: upgraded }).catch(() => undefined);
      user.password = upgraded;
    }

    return responseWithSession(request, userId, user, rememberMe);
  } catch (error) {
    return handleError(error);
  }
}

export async function handleSession(request: Request): Promise<Response> {
  try {
    const session = await readSessionUser(request);
    // Return 200 with success:false when no valid session exists so the login
    // screen does not log a noisy 401 error in the browser console.
    if (!session) return json({ success: false, user: null });
    return json({ success: true, user: session.user });
  } catch (error) {
    return handleError(error);
  }
}

export async function handleLogout(request: Request): Promise<Response> {
  try {
    const token = parseCookies(request)[SESSION_COOKIE];
    if (token) {
      await dbDelete(`couriertrack/webSessions/${tokenHash(token)}`).catch(() => undefined);
    }
    const cleared = sessionCookie(request, "", 0);
    return json({ success: true }, 200, { "Set-Cookie": cleared });
  } catch (error) {
    return handleError(error);
  }
}

export async function handleVerifyPassword(request: Request): Promise<Response> {
  try {
    const session = await readSessionUser(request);
    if (!session) return fail(401, "Session expired. Please sign in again.");

    const body = await readJson(request);
    const password = typeof body.password === "string" ? body.password : "";
    if (!password) return fail(400, "Password is required");

    const identity = `${getClientIp(request)}|${session.userId}`;
    const lockedMs = await checkLockout("verify", identity);
    if (lockedMs > 0) return fail(429, lockoutMessage(lockedMs));

    const stored = await dbGet<StoredUser>(`users/${session.userId}`);
    if (!stored || typeof stored.password !== "string") {
      return fail(401, "Session expired. Please sign in again.");
    }

    if (!verifyPasswordServer(password, stored.password)) {
      const remaining = await recordFailure("verify", identity);
      if (remaining > 0) return fail(429, lockoutMessage(remaining));
      return fail(401, "Incorrect password");
    }

    await clearAttempts("verify", identity);
    if (needsPasswordRehash(stored.password)) {
      const upgraded = hashPasswordServer(password);
      await dbPatch(`users/${session.userId}`, { password: upgraded }).catch(() => undefined);
    }
    return json({ success: true });
  } catch (error) {
    return handleError(error);
  }
}

export function preflightResponse(): Response {
  return new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    },
  });
}
