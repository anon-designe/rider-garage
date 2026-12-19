#!/usr/bin/env node
/**
 * Manage OwnTracks (iPhone) tracker tokens for the Rider Garage map.
 *
 * Tokens are stored only as SHA-256 hashes under couriertrack/iosTrackers in the
 * Firebase Realtime Database (the same node the website backend reads).
 *
 * Usage:
 *   node scripts/ios-tracker-token.mjs create <driverId> [label...]
 *   node scripts/ios-tracker-token.mjs list
 *   node scripts/ios-tracker-token.mjs revoke <trackerKey | uniqueKeyPrefix>
 *
 * Optional environment:
 *   COURIERTRACK_FIREBASE_DB_URL / FIREBASE_DB_URL   (defaults to the Rider Garage RTDB)
 *   FIREBASE_DB_SECRET                               (only if the database requires auth)
 *   IOS_TRACKER_PUBLIC_URL                           (defaults to the production website)
 */
import crypto from "node:crypto";

const DEFAULT_DB_URL = "https://rider-garage-default-rtdb.firebaseio.com";
const DEFAULT_PUBLIC_URL = "https://rider-garage-anon-s-projects4.vercel.app";
const ROOT = "couriertrack";
const REGISTRY = "iosTrackers";

const DB_URL = (process.env.COURIERTRACK_FIREBASE_DB_URL || process.env.FIREBASE_DB_URL || DEFAULT_DB_URL)
  .trim()
  .replace(/\/+$/, "");
const DB_SECRET = (process.env.FIREBASE_DB_SECRET || "").trim();
const PUBLIC_URL = (process.env.IOS_TRACKER_PUBLIC_URL || DEFAULT_PUBLIC_URL)
  .trim()
  .replace(/\/+$/, "");

function dbUrl(path) {
  const clean = path.replace(/^\/+/, "");
  const auth = DB_SECRET ? `?auth=${encodeURIComponent(DB_SECRET)}` : "";
  return `${DB_URL}/${clean}.json${auth}`;
}

async function dbRequest(method, path, body) {
  const response = await fetch(dbUrl(path), {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    const hint =
      response.status === 401 || response.status === 403
        ? " (if the database rules require auth, set FIREBASE_DB_SECRET)"
        : "";
    throw new Error(`Firebase ${method} ${path} failed with ${response.status}${hint} ${text.slice(0, 160)}`.trim());
  }
  const text = await response.text();
  if (!text.trim()) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function sha256(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function formatDate(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "-";
  return new Date(value).toISOString().replace("T", " ").replace(/\.\d+Z$/, "Z");
}

function printUsage() {
  console.log(`Usage:
  node scripts/ios-tracker-token.mjs create <driverId> [label...]
  node scripts/ios-tracker-token.mjs list
  node scripts/ios-tracker-token.mjs revoke <trackerKey | uniqueKeyPrefix>

Environment (optional):
  COURIERTRACK_FIREBASE_DB_URL / FIREBASE_DB_URL   Firebase RTDB base URL
  FIREBASE_DB_SECRET                               RTDB secret, if rules require auth
  IOS_TRACKER_PUBLIC_URL                           Website base URL used in the printed link`);
}

async function createToken(args) {
  const driverId = (args[0] || "").trim();
  if (!driverId) {
    console.error("Missing <driverId>.");
    printUsage();
    process.exitCode = 1;
    return;
  }
  const label = args.slice(1).join(" ").trim();

  const drivers = (await dbRequest("GET", "drivers")) || {};
  const driver = drivers[driverId];
  if (!driver || typeof driver !== "object") {
    console.error(`Driver "${driverId}" was not found in /drivers.`);
    const ids = Object.keys(drivers);
    console.error(ids.length ? `Available drivers: ${ids.join(", ")}` : "No drivers exist yet.");
    process.exitCode = 1;
    return;
  }

  const token = `ot_${crypto.randomBytes(24).toString("base64url")}`;
  const key = sha256(token);
  const now = Date.now();
  await dbRequest("PUT", `${ROOT}/${REGISTRY}/${key}`, {
    driverId,
    label,
    createdAtMs: now,
  });

  const url = `${PUBLIC_URL}/api/track/owntracks/${token}`;
  console.log("OwnTracks tracker created.");
  console.log(`  Driver       : ${driverId}${driver.name ? ` (${driver.name})` : ""}`);
  if (label) console.log(`  Label        : ${label}`);
  console.log(`  Tracker key  : ${key}`);
  console.log(`  OwnTracks URL: ${url}`);
  console.log("");
  console.log("In OwnTracks (iPhone): Settings -> Connection -> Mode: HTTP, URL: the OwnTracks URL above.");
  console.log("The token is shown only now (only its hash is stored). Keep the URL private.");
  console.log(`Revoke with: node scripts/ios-tracker-token.mjs revoke ${key}`);
}

async function listTokens() {
  const registry = (await dbRequest("GET", `${ROOT}/${REGISTRY}`)) || {};
  const rows = Object.entries(registry).map(([key, entry]) => ({
    key,
    driverId: entry?.driverId || "-",
    label: entry?.label || "",
    createdAt: entry?.createdAtMs,
    lastSeenAt: entry?.lastSeenAtMs,
    lastFixAt: entry?.lastFixAtMs,
  }));
  if (rows.length === 0) {
    console.log("No OwnTracks trackers registered.");
    return;
  }
  rows.sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
  console.log(`${"KEY".padEnd(14)}  ${"DRIVER".padEnd(12)}  ${"LABEL".padEnd(20)}  ${"CREATED".padEnd(21)}  LAST SEEN`);
  for (const row of rows) {
    console.log(
      `${row.key.slice(0, 12).padEnd(14)}  ${row.driverId.padEnd(12)}  ${row.label.padEnd(20)}  ${formatDate(row.createdAt).padEnd(21)}  ${formatDate(row.lastSeenAt)}`,
    );
  }
  console.log(`\n${rows.length} tracker(s). Use the full key for revoke.`);
}

async function revokeToken(args) {
  const lookup = (args[0] || "").trim();
  if (!lookup) {
    console.error("Missing <trackerKey | uniqueKeyPrefix>.");
    printUsage();
    process.exitCode = 1;
    return;
  }
  const registry = (await dbRequest("GET", `${ROOT}/${REGISTRY}`)) || {};
  const keys = Object.keys(registry);
  let matches = keys.filter((key) => key === lookup);
  if (matches.length === 0) {
    matches = keys.filter((key) => key.startsWith(lookup));
  }
  if (matches.length === 0) {
    console.error(`No tracker matches "${lookup}".`);
    process.exitCode = 1;
    return;
  }
  if (matches.length > 1) {
    console.error(`"${lookup}" is ambiguous; it matches ${matches.length} trackers. Use a longer key.`);
    process.exitCode = 1;
    return;
  }
  const key = matches[0];
  await dbRequest("DELETE", `${ROOT}/${REGISTRY}/${key}`);
  console.log(`Revoked tracker ${key} (driver ${registry[key]?.driverId || "?"}).`);
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (command === "create") return createToken(args);
  if (command === "list") return listTokens();
  if (command === "revoke") return revokeToken(args);
  printUsage();
  if (command) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
