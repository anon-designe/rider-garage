#!/usr/bin/env node
/**
 * CourierTrack local/dev backend.
 *
 * Implements the provisional contract consumed by the Android app:
 *   POST /api/auth/login
 *   POST /api/auth/pair       (App ID pairing using the Rider Garage drivers list)
 *   POST /api/auth/refresh
 *   POST /api/automation/event  (single call for Shortcuts / MacroDroid, no-app clients)
 *   POST /api/tracking/sessions/start
 *   POST /api/tracking/location
 *   POST /api/tracking/sessions/end
 *   GET  /api/tracking/sessions?page=1&page_size=20
 *   GET  /health
 *
 * Zero npm dependencies (Node 18+ built-ins only). State is persisted to
 * ./data/store.json. Also mirrors accepted live locations into the existing
 * Rider Garage Firebase Realtime Database at drivers/{courierId}/location so the
 * web dashboard shows the courier on its map. The mirror targets the Rider
 * Garage RTDB by default and can be disabled with FIREBASE_MIRROR=0. When
 * FIREBASE_DB_SECRET is set it is sent as ?auth=; otherwise the write relies on
 * the project's open RTDB rules (local/dev only).
 */
import http from "node:http";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || "0.0.0.0";
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(__dirname, "data");
const DB_FILE = path.join(DATA_DIR, "store.json");
const ACCESS_TTL_SECONDS = Math.max(30, Number(process.env.ACCESS_TOKEN_TTL_SECONDS || 3600));
const REFRESH_TTL_MS = Math.max(1, Number(process.env.REFRESH_TOKEN_TTL_DAYS || 30)) * 24 * 60 * 60 * 1000;
const DEFAULT_FIREBASE_DB_URL = "https://rider-garage-default-rtdb.firebaseio.com";
const FIREBASE_DB_URL = (process.env.FIREBASE_DB_URL ?? DEFAULT_FIREBASE_DB_URL).trim().replace(/\/+$/, "");
const FIREBASE_DB_SECRET = (process.env.FIREBASE_DB_SECRET || "").trim();
const FIREBASE_MIRROR_DISABLED = process.env.FIREBASE_MIRROR === "0";
const FIREBASE_MIRROR_ENABLED = Boolean(FIREBASE_DB_URL) && !FIREBASE_MIRROR_DISABLED;
const LOG_REQUESTS = process.env.LOG_REQUESTS !== "0";
const PLATFORMS = new Set(["WOLT", "EFOOD", "OTHER"]);

/** Demo couriers seeded on first run (credentials are documented in README.md). */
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
// Persistence
// ---------------------------------------------------------------------------

function hashPassword(password, salt = crypto.randomBytes(16).toString("hex")) {
  const derived = crypto.scryptSync(String(password), salt, 32).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

function verifyPassword(password, stored) {
  const parts = String(stored || "").split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const expected = Buffer.from(parts[2], "hex");
  const actual = crypto.scryptSync(String(password), parts[1], expected.length || 32);
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

function createInitialDb() {
  return {
    version: 1,
    jwtSecret: crypto.randomBytes(48).toString("hex"),
    users: SEED_COURIERS.map(({ password, ...courier }) => ({
      ...courier,
      passwordHash: hashPassword(password),
    })),
    refreshTokens: {},
    sessions: [],
    deviceLinks: {},
  };
}

function loadDb() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  let db = null;
  if (fs.existsSync(DB_FILE)) {
    try {
      db = JSON.parse(fs.readFileSync(DB_FILE, "utf8"));
    } catch (error) {
      const backup = `${DB_FILE}.corrupt-${Date.now()}`;
      fs.copyFileSync(DB_FILE, backup);
      console.warn(`[db] store.json was unreadable (${error.message}); backed up to ${backup} and reseeded.`);
    }
  }
  if (!db || !Array.isArray(db.users) || !Array.isArray(db.sessions) || typeof db.jwtSecret !== "string") {
    db = createInitialDb();
  }
  db.refreshTokens ||= {};
  db.sessions ||= [];
  db.deviceLinks ||= {};
  if (db.users.length === 0) {
    db.users = createInitialDb().users;
  }
  saveDb(db);
  return db;
}

function saveDb(db) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${DB_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2), "utf8");
  fs.renameSync(tmp, DB_FILE);
}

const db = loadDb();

// ---------------------------------------------------------------------------
// Tokens
// ---------------------------------------------------------------------------

function base64url(value) {
  return Buffer.from(value).toString("base64url");
}

function signJwt(payload) {
  const header = base64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = base64url(JSON.stringify(payload));
  const data = `${header}.${body}`;
  const signature = crypto.createHmac("sha256", db.jwtSecret).update(data).digest("base64url");
  return `${data}.${signature}`;
}

function verifyJwt(token) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3) return null;
  const data = `${parts[0]}.${parts[1]}`;
  const expected = crypto.createHmac("sha256", db.jwtSecret).update(data).digest();
  let actual;
  try {
    actual = Buffer.from(parts[2], "base64url");
  } catch {
    return null;
  }
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
    const nowSeconds = Math.floor(Date.now() / 1000);
    if (typeof payload.exp !== "number" || payload.exp <= nowSeconds) return null;
    return payload;
  } catch {
    return null;
  }
}

function issueAccessToken(user) {
  const nowSeconds = Math.floor(Date.now() / 1000);
  return signJwt({
    sub: user.id,
    courier_id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    iat: nowSeconds,
    exp: nowSeconds + ACCESS_TTL_SECONDS,
    jti: crypto.randomUUID(),
  });
}

function hashRefreshToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function issueRefreshToken(user) {
  const token = crypto.randomBytes(32).toString("base64url");
  db.refreshTokens[hashRefreshToken(token)] = {
    courierId: user.id,
    expiresAtMs: Date.now() + REFRESH_TTL_MS,
  };
  // Opportunistically prune expired tokens.
  const now = Date.now();
  for (const [key, entry] of Object.entries(db.refreshTokens)) {
    if (!entry || entry.expiresAtMs <= now) delete db.refreshTokens[key];
  }
  return token;
}

function publicCourier(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    vehicle: user.vehicle,
    app_id: user.appId || null,
  };
}

function tokenResponse(user, refreshToken) {
  return {
    success: true,
    data: {
      access_token: issueAccessToken(user),
      refresh_token: refreshToken,
      token_type: "Bearer",
      expires_in: ACCESS_TTL_SECONDS,
      courier: publicCourier(user),
    },
  };
}

// ---------------------------------------------------------------------------
// HTTP helpers
// ---------------------------------------------------------------------------

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(payload),
    "Cache-Control": "no-store",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  });
  res.end(payload);
}

function fail(res, status, message) {
  sendJson(res, status, { success: false, message });
}

function readJson(req, maxBytes = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new HttpError(413, "Request body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (chunks.length === 0) return resolve({});
      const text = Buffer.concat(chunks).toString("utf8").trim();
      if (!text) return resolve({});
      try {
        const parsed = JSON.parse(text);
        if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
          return reject(new HttpError(400, "JSON object body expected"));
        }
        resolve(parsed);
      } catch {
        reject(new HttpError(400, "Invalid JSON body"));
      }
    });
    req.on("error", reject);
  });
}

function authenticate(req, res) {
  const header = req.headers.authorization || "";
  const match = /^Bearer\s+(.+)$/i.exec(Array.isArray(header) ? header[0] : header);
  if (!match) {
    fail(res, 401, "Authentication required");
    return null;
  }
  const payload = verifyJwt(match[1].trim());
  if (!payload) {
    fail(res, 401, "Invalid or expired access token");
    return null;
  }
  const user = db.users.find((candidate) => candidate.id === payload.sub);
  if (!user) {
    fail(res, 401, "Unknown courier");
    return null;
  }
  return user;
}

function normalizeIdentifier(value) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function normalizePhone(value) {
  return typeof value === "string" ? value.replace(/[\s\-().]/g, "") : "";
}

/** Phone comparison that tolerates a leading country code (e.g. +30) on either side. */
function phonesMatch(a, b) {
  const left = typeof a === "string" ? a.replace(/\D/g, "") : "";
  const right = typeof b === "string" ? b.replace(/\D/g, "") : "";
  return Boolean(left && right) && (left === right || left.endsWith(right) || right.endsWith(left));
}

function findUserByIdentifier(identifier) {
  const raw = typeof identifier === "string" ? identifier.trim() : "";
  if (!raw) return null;
  const lowered = raw.toLowerCase();
  const phone = normalizePhone(raw);
  return (
    db.users.find((user) => (user.email || "").toLowerCase() === lowered) ||
    db.users.find((user) => normalizePhone(user.phone || "") === phone) ||
    null
  );
}

function findUserByAppId(appId) {
  const wanted = String(appId || "").trim().toLowerCase();
  if (!wanted) return null;
  return db.users.find((user) => String(user.appId || "").trim().toLowerCase() === wanted) || null;
}

/**
 * Finds the Rider Garage driver whose profile carries the given Wolt/eFood App ID.
 * Reads the public `drivers` node from Firebase RTDB (same schema the web dashboard uses).
 */
async function listDriversInFirebase() {
  if (!FIREBASE_DB_URL) return [];
  let response;
  try {
    response = await fetch(`${FIREBASE_DB_URL}/drivers.json`, {
      signal: AbortSignal.timeout(6000),
    });
  } catch {
    throw new HttpError(503, "Could not reach the Rider Garage driver list");
  }
  if (!response.ok) throw new HttpError(502, "Rider Garage driver lookup failed");
  let drivers;
  try {
    drivers = await response.json();
  } catch {
    return [];
  }
  if (!drivers || typeof drivers !== "object") return [];
  const out = [];
  for (const [id, driver] of Object.entries(drivers)) {
    if (!driver || typeof driver !== "object") continue;
    out.push({
      id,
      appId: typeof driver.appId === "string" ? driver.appId.trim() : "",
      name: typeof driver.name === "string" ? driver.name.trim() : "",
      phone: typeof driver.phone === "string" ? driver.phone.trim() : "",
    });
  }
  return out;
}

async function lookupDriverInFirebase(appId) {
  const wanted = String(appId || "").trim().toLowerCase();
  if (!wanted) return null;
  const drivers = await listDriversInFirebase();
  return drivers.find((driver) => driver.appId && driver.appId.toLowerCase() === wanted) || null;
}

// ---------------------------------------------------------------------------
// Geo helpers
// ---------------------------------------------------------------------------

function isValidCoordinate(latitude, longitude) {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return false;
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return false;
  if (latitude === 0 && longitude === 0) return false;
  return true;
}

function haversineMeters(lat1, lng1, lat2, lng2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const earthRadius = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * earthRadius * Math.asin(Math.min(1, Math.sqrt(a)));
}

function optionalFiniteNumber(value, fieldName) {
  if (value === undefined || value === null || value === "") return null;
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) throw new HttpError(422, `${fieldName} must be a finite number`);
  return num;
}

// ---------------------------------------------------------------------------
// Optional Firebase RTDB mirror (existing Rider Garage dashboard schema)
// ---------------------------------------------------------------------------

const mirrorQueue = new Map();
let mirrorRunning = false;

function queueFirebaseMirror(courierId, location) {
  if (!FIREBASE_MIRROR_ENABLED) return;
  mirrorQueue.set(courierId, location);
  void flushFirebaseMirror();
}

async function flushFirebaseMirror() {
  if (mirrorRunning) return;
  mirrorRunning = true;
  try {
    while (mirrorQueue.size > 0) {
      const [courierId, location] = mirrorQueue.entries().next().value;
      mirrorQueue.delete(courierId);
      const authQuery = FIREBASE_DB_SECRET ? `&auth=${encodeURIComponent(FIREBASE_DB_SECRET)}` : "";
      const url =
        `${FIREBASE_DB_URL}/drivers/${encodeURIComponent(courierId)}/location.json` +
        `?print=silent${authQuery}`;
      try {
        const response = await fetch(url, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(location),
          signal: AbortSignal.timeout(8000),
        });
        if (!response.ok) {
          console.warn(`[mirror] Firebase RTDB responded ${response.status} for ${courierId}`);
        }
      } catch (error) {
        console.warn(`[mirror] Firebase RTDB update failed for ${courierId}: ${error?.message || error}`);
      }
    }
  } finally {
    mirrorRunning = false;
  }
}

// ---------------------------------------------------------------------------
// Session helpers
// ---------------------------------------------------------------------------

function sessionToJson(session) {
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

// ---------------------------------------------------------------------------
// Route handlers
// ---------------------------------------------------------------------------

async function handleLogin(req, res) {
  const body = await readJson(req);
  const identifier =
    (typeof body.email === "string" && body.email.trim()) ||
    (typeof body.phone === "string" && body.phone.trim()) ||
    "";
  const password = typeof body.password === "string" ? body.password : "";
  if (!identifier || !password) {
    return fail(res, 400, "Email/phone and password are required");
  }
  const user = findUserByIdentifier(identifier);
  if (!user || !verifyPassword(password, user.passwordHash)) {
    return fail(res, 401, "Invalid credentials");
  }
  const refreshToken = issueRefreshToken(user);
  saveDb(db);
  sendJson(res, 200, tokenResponse(user, refreshToken));
}

async function handlePair(req, res) {
  const body = await readJson(req);
  const raw = body.app_id ?? body.appId;
  const appId = typeof raw === "string" || typeof raw === "number" ? String(raw).trim() : "";
  if (!appId) return fail(res, 422, "app_id is required");
  if (!/^[A-Za-z0-9._-]{2,40}$/.test(appId)) return fail(res, 422, "app_id is invalid");

  // Cached pairing (or a local driver with an appId) wins so repeat pairing keeps working offline.
  let user = findUserByAppId(appId);
  if (!user) {
    const driver = await lookupDriverInFirebase(appId);
    if (!driver) return fail(res, 404, "No driver found with this App ID");
    user = db.users.find((candidate) => candidate.id === driver.id) || null;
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
      db.users.push(user);
    } else {
      // Keep the local courier record in sync with the driver profile on the website.
      user.appId = driver.appId;
      if (driver.name) user.name = driver.name;
      if (driver.phone) user.phone = driver.phone;
    }
    saveDb(db);
  }
  const refreshToken = issueRefreshToken(user);
  saveDb(db);
  sendJson(res, 200, tokenResponse(user, refreshToken));
}

/**
 * Zero-touch linking: identifies this device by its stable device id and links it to the
 * courier configured as the auto-link default. No App ID, email or password is needed.
 */
async function handleAutoLink(req, res) {
  const body = await readJson(req);
  const rawDevice = body.device_id ?? body.deviceId;
  const deviceId = typeof rawDevice === "string" ? rawDevice.trim() : "";

  if (deviceId && db.deviceLinks[deviceId]) {
    const mapped = db.users.find((candidate) => candidate.id === db.deviceLinks[deviceId]);
    if (mapped) {
      const refreshToken = issueRefreshToken(mapped);
      saveDb(db);
      sendJson(res, 200, tokenResponse(mapped, refreshToken));
      return;
    }
  }

  let driver = null;
  const configured = (process.env.COURIERTRACK_AUTO_COURIER_ID || "").trim();
  if (configured) {
    const drivers = await listDriversInFirebase();
    driver = drivers.find((candidate) => candidate.id === configured) || null;
    if (!driver) {
      return fail(res, 404, `COURIERTRACK_AUTO_COURIER_ID "${configured}" does not match any Rider Garage driver`);
    }
  } else {
    const drivers = await listDriversInFirebase();
    if (drivers.length === 0) {
      return fail(res, 404, "No drivers configured in Rider Garage");
    }
    if (drivers.length > 1) {
      return fail(res, 409, "Multiple drivers configured; set COURIERTRACK_AUTO_COURIER_ID to choose the default courier");
    }
    driver = drivers[0];
  }

  let user = db.users.find((candidate) => candidate.id === driver.id) || null;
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
    db.users.push(user);
  } else {
    user.appId = driver.appId;
    if (driver.name) user.name = driver.name;
    if (driver.phone) user.phone = driver.phone;
  }
  saveDb(db);

  if (deviceId) {
    db.deviceLinks[deviceId] = user.id;
    saveDb(db);
  }
  const refreshToken = issueRefreshToken(user);
  saveDb(db);
  sendJson(res, 200, tokenResponse(user, refreshToken));
}

async function handleRefresh(req, res) {
  const body = await readJson(req);
  const refreshToken = typeof body.refresh_token === "string" ? body.refresh_token.trim() : "";
  if (!refreshToken) return fail(res, 400, "refresh_token is required");
  const key = hashRefreshToken(refreshToken);
  const entry = db.refreshTokens[key];
  if (!entry) return fail(res, 401, "Invalid refresh token");
  if (entry.expiresAtMs <= Date.now()) {
    delete db.refreshTokens[key];
    saveDb(db);
    return fail(res, 401, "Refresh token expired");
  }
  const user = db.users.find((candidate) => candidate.id === entry.courierId);
  if (!user) {
    delete db.refreshTokens[key];
    saveDb(db);
    return fail(res, 401, "Unknown courier");
  }
  // Rotate the refresh token on every use.
  delete db.refreshTokens[key];
  const rotated = issueRefreshToken(user);
  saveDb(db);
  sendJson(res, 200, tokenResponse(user, rotated));
}

async function handleStartSession(req, res) {
  const user = authenticate(req, res);
  if (!user) return;
  const body = await readJson(req);
  const platform = typeof body.platform === "string" ? body.platform.trim().toUpperCase() : "";
  if (!PLATFORMS.has(platform)) {
    return fail(res, 422, "platform must be one of WOLT, EFOOD, OTHER");
  }
  const deviceId = typeof body.device_id === "string" ? body.device_id.trim() : "";
  if (!deviceId) return fail(res, 422, "device_id is required");

  const active = db.sessions.find((s) => s.courierId === user.id && !s.endedAtMs);
  if (active) {
    return fail(res, 409, "A tracking session is already active");
  }

  const session = {
    id: `ses_${crypto.randomUUID()}`,
    courierId: user.id,
    platform,
    deviceId,
    startedAtMs: Date.now(),
    endedAtMs: null,
    distanceMeters: 0,
    pointCount: 0,
    lastLocation: null,
    locations: [],
  };
  db.sessions.push(session);
  saveDb(db);
  sendJson(res, 200, {
    success: true,
    data: {
      session_id: session.id,
      courier_id: user.id,
      platform: session.platform,
      started_at: new Date(session.startedAtMs).toISOString(),
    },
  });
}

async function handleLocation(req, res) {
  const user = authenticate(req, res);
  if (!user) return;
  const body = await readJson(req);

  if (body.courier_id !== undefined && body.courier_id !== null && body.courier_id !== "") {
    if (String(body.courier_id) !== user.id) {
      return fail(res, 403, "courier_id does not match the authenticated courier");
    }
  }
  const sessionId = typeof body.session_id === "string" ? body.session_id.trim() : "";
  if (!sessionId) return fail(res, 422, "session_id is required");

  const session = db.sessions.find((s) => s.id === sessionId);
  if (!session) return fail(res, 410, "Session is not active");
  if (session.courierId !== user.id) {
    return fail(res, 403, "Session does not belong to this courier");
  }
  if (session.endedAtMs) return fail(res, 410, "Session has already ended");

  const latitude = Number(body.latitude);
  const longitude = Number(body.longitude);
  if (typeof body.latitude !== "number" || typeof body.longitude !== "number" ||
      !isValidCoordinate(latitude, longitude)) {
    return fail(res, 422, "Invalid latitude/longitude");
  }
  const accuracy = optionalFiniteNumber(body.accuracy, "accuracy");
  if (accuracy === null || accuracy <= 0) {
    return fail(res, 422, "accuracy must be a positive number");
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
  session.distanceMeters = Number(((session.distanceMeters || 0) + delta).toFixed(2));
  session.pointCount = (session.pointCount || 0) + 1;
  session.lastLocation = { lat: latitude, lng: longitude, accuracy, updatedAt: nowMs, timestampMs };
  session.locations.push({
    lat: latitude,
    lng: longitude,
    accuracy,
    speed,
    bearing,
    altitude,
    timestampMs,
    receivedAtMs: nowMs,
  });
  // Keep the stored history bounded for long demo sessions.
  if (session.locations.length > 5000) session.locations.splice(0, session.locations.length - 5000);
  saveDb(db);

  const mirrorPayload = { lat: latitude, lng: longitude, updatedAt: nowMs, accuracy };
  if (speed !== null) mirrorPayload.speed = speed;
  if (bearing !== null) mirrorPayload.heading = bearing;
  queueFirebaseMirror(user.id, mirrorPayload);

  sendJson(res, 200, {
    success: true,
    data: {
      accepted: true,
      session_id: session.id,
      point_count: session.pointCount,
      distance_meters: session.distanceMeters,
    },
  });
}

async function handleEndSession(req, res) {
  const user = authenticate(req, res);
  if (!user) return;
  const body = await readJson(req);
  const sessionId = typeof body.session_id === "string" ? body.session_id.trim() : "";
  if (!sessionId) return fail(res, 422, "session_id is required");

  const session = db.sessions.find((s) => s.id === sessionId);
  if (!session) return fail(res, 404, "Session not found");
  if (session.courierId !== user.id) {
    return fail(res, 403, "Session does not belong to this courier");
  }
  if (session.endedAtMs) return fail(res, 410, "Session has already ended");

  session.endedAtMs = Date.now();
  saveDb(db);
  const json = sessionToJson(session);
  sendJson(res, 200, {
    success: true,
    data: {
      session_id: session.id,
      ended_at: json.ended_at,
      duration_seconds: json.duration_seconds,
      distance_meters: json.distance_meters,
    },
  });
}

/**
 * Single entry point for no-app automations (iOS Shortcuts / Android MacroDroid).
 * Identifies the driver by App ID + phone from the Rider Garage driver list, then
 * reuses the normal tracking handlers internally so the stored data is identical.
 */
async function handleAutomationEvent(req, res) {
  const body = await readJson(req);
  const appId = typeof body.app_id === "string" ? body.app_id.trim() : "";
  const phoneRaw = typeof body.phone === "string" ? body.phone.trim() : "";
  if (!appId || !phoneRaw) return fail(res, 422, "app_id and phone are required");

  const drivers = await listDriversInFirebase();
  const driver = drivers.find(
    (candidate) =>
      String(candidate.appId || "").trim() === appId &&
      phonesMatch(candidate.phone, phoneRaw),
  );
  if (!driver) return fail(res, 404, "No Rider Garage driver matches this App ID and phone");

  let user = db.users.find((candidate) => candidate.id === driver.id) || null;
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
    db.users.push(user);
  } else {
    user.appId = driver.appId;
    if (driver.name) user.name = driver.name;
    if (driver.phone) user.phone = driver.phone;
  }
  saveDb(db);

  const event = String(body.event || "").trim().toLowerCase();
  const deviceId =
    typeof body.device_id === "string" && body.device_id.trim()
      ? body.device_id.trim()
      : `automation-${driver.id}`;

  function internalCall(payload) {
    const token = issueAccessToken(user);
    const fakeReq = new Readable({ read() {} });
    fakeReq.headers = { authorization: `Bearer ${token}` };
    fakeReq.push(JSON.stringify(payload));
    fakeReq.push(null);
    const captured = {};
    const fakeRes = {
      writeHead(status, headers) {
        captured.status = status;
        captured.headers = headers;
      },
      end(payload) {
        captured.body = payload ? JSON.parse(payload) : null;
      },
    };
    return { fakeReq, fakeRes, captured };
  }

  let call;
  let handler;
  if (event === "start") {
    call = internalCall({ platform: body.platform ?? "WOLT", device_id: deviceId });
    handler = handleStartSession;
  } else if (event === "location" || event === "ping") {
    const explicit = typeof body.session_id === "string" ? body.session_id.trim() : "";
    const active = db.sessions.find((s) => s.courierId === user.id && !s.endedAtMs);
    const sessionId = explicit || (active ? active.id : "");
    if (!sessionId) return fail(res, 409, "No active tracking session for this driver");
    call = internalCall({
      session_id: sessionId,
      latitude: body.latitude,
      longitude: body.longitude,
      accuracy: body.accuracy,
      speed: body.speed,
      bearing: body.bearing,
      altitude: body.altitude,
      timestamp: body.timestamp,
    });
    handler = handleLocation;
  } else if (event === "end" || event === "stop") {
    const explicit = typeof body.session_id === "string" ? body.session_id.trim() : "";
    const active = db.sessions.find((s) => s.courierId === user.id && !s.endedAtMs);
    const sessionId = explicit || (active ? active.id : "");
    if (!sessionId) return fail(res, 409, "No active tracking session for this driver");
    call = internalCall({ session_id: sessionId });
    handler = handleEndSession;
  } else {
    return fail(res, 422, "event must be start, location/ping or end/stop");
  }

  await handler(call.fakeReq, call.fakeRes);
  sendJson(res, call.captured.status || 200, call.captured.body);
}

function handleListSessions(req, res, url) {
  const user = authenticate(req, res);
  if (!user) return;
  const rawPage = Number.parseInt(url.searchParams.get("page") || "1", 10);
  const rawSize = Number.parseInt(url.searchParams.get("page_size") || "20", 10);
  const page = Number.isFinite(rawPage) && rawPage > 0 ? rawPage : 1;
  const pageSize = Number.isFinite(rawSize) ? Math.min(100, Math.max(1, rawSize)) : 20;

  const sessions = db.sessions
    .filter((s) => s.courierId === user.id)
    .sort((a, b) => b.startedAtMs - a.startedAtMs);
  const total = sessions.length;
  const offset = (page - 1) * pageSize;
  const pageItems = sessions.slice(offset, offset + pageSize).map(sessionToJson);
  sendJson(res, 200, {
    success: true,
    data: {
      items: pageItems,
      page,
      page_size: pageSize,
      total,
      has_more: offset + pageItems.length < total,
    },
  });
}

function locationToMirror(session) {
  const loc = session.lastLocation;
  if (!loc) return null;
  const payload = { lat: loc.lat, lng: loc.lng, updatedAt: loc.updatedAt, accuracy: loc.accuracy };
  if (loc.speed !== null && loc.speed !== undefined) payload.speed = loc.speed;
  if (loc.bearing !== null && loc.bearing !== undefined) payload.heading = loc.bearing;
  return payload;
}

/** Push the latest stored location per courier so the web map reflects history after a restart. */
function backfillFirebaseMirror() {
  if (!FIREBASE_MIRROR_ENABLED) return;
  const latest = new Map();
  for (const session of db.sessions) {
    const payload = locationToMirror(session);
    if (!payload) continue;
    const current = latest.get(session.courierId);
    if (!current || (payload.updatedAt || 0) > (current.updatedAt || 0)) {
      latest.set(session.courierId, payload);
    }
  }
  for (const [courierId, payload] of latest) queueFirebaseMirror(courierId, payload);
}

function handleHealth(res) {
  sendJson(res, 200, {
    ok: true,
    service: "couriertrack-backend",
    time: new Date().toISOString(),
    firebaseMirror: FIREBASE_MIRROR_ENABLED,
  });
}

// ---------------------------------------------------------------------------
// Server
// ---------------------------------------------------------------------------

const server = http.createServer(async (req, res) => {
  const startedAt = Date.now();
  const method = (req.method || "GET").toUpperCase();
  let url;
  try {
    url = new URL(req.url || "/", "http://localhost");
  } catch {
    fail(res, 400, "Invalid URL");
    return;
  }
  const pathname = url.pathname.replace(/\/+$/, "") || "/";

  if (method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    });
    res.end();
    return;
  }

  try {
    if (method === "GET" && pathname === "/health") {
      handleHealth(res);
    } else if (method === "POST" && pathname === "/api/auth/login") {
      await handleLogin(req, res);
    } else if (method === "POST" && pathname === "/api/auth/pair") {
      await handlePair(req, res);
    } else if (method === "POST" && pathname === "/api/auth/auto") {
      await handleAutoLink(req, res);
    } else if (method === "POST" && pathname === "/api/auth/refresh") {
      await handleRefresh(req, res);
    } else if (method === "POST" && pathname === "/api/automation/event") {
      await handleAutomationEvent(req, res);
    } else if (method === "POST" && pathname === "/api/tracking/sessions/start") {
      await handleStartSession(req, res);
    } else if (method === "POST" && pathname === "/api/tracking/location") {
      await handleLocation(req, res);
    } else if (method === "POST" && pathname === "/api/tracking/sessions/end") {
      await handleEndSession(req, res);
    } else if (method === "GET" && pathname === "/api/tracking/sessions") {
      handleListSessions(req, res, url);
    } else {
      fail(res, 404, "Not found");
    }
  } catch (error) {
    if (error instanceof HttpError) {
      if (!res.headersSent) fail(res, error.status, error.message);
    } else {
      console.error("[server] Unhandled error:", error?.message || error);
      if (!res.headersSent) fail(res, 500, "Internal server error");
    }
  } finally {
    if (LOG_REQUESTS) {
      res.once("finish", () => {
        console.log(`${method} ${pathname} -> ${res.statusCode} (${Date.now() - startedAt}ms)`);
      });
    }
  }
});

server.listen(PORT, HOST, () => {
  const address = server.address();
  const actualPort = typeof address === "object" && address ? address.port : PORT;
  console.log("");
  console.log("CourierTrack backend is running");
  console.log(`  Local:    http://localhost:${actualPort}/`);
  console.log(`  Emulator: http://10.0.2.2:${actualPort}/`);
  for (const entries of Object.values(os.networkInterfaces())) {
    for (const entry of entries || []) {
      if (entry.family === "IPv4" && !entry.internal) {
        console.log(`  LAN:      http://${entry.address}:${actualPort}/`);
      }
    }
  }
  console.log(`  Data:     ${DB_FILE}`);
  console.log(`  Firebase mirror: ${FIREBASE_MIRROR_ENABLED ? "enabled -> " + FIREBASE_DB_URL + (FIREBASE_DB_SECRET ? " (with auth secret)" : " (no auth secret, open rules)") : "disabled (set FIREBASE_MIRROR=0 to disable)"}`);
  console.log("  Demo couriers (first run):");
  for (const courier of SEED_COURIERS) {
    console.log(`    ${courier.email} / ${courier.phone}  password: ${courier.password}  (id ${courier.id})`);
  }
  console.log("");
  backfillFirebaseMirror();
});

function shutdown() {
  saveDb(db);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500).unref();
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
