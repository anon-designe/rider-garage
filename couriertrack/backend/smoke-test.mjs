#!/usr/bin/env node
/**
 * End-to-end smoke test for the local backend. Starts server.mjs on a random port
 * with a temporary data directory, exercises every endpoint and contract edge case,
 * then cleans up. Run with: npm test
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const port = 19000 + Math.floor(Math.random() * 2000);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "couriertrack-backend-test-"));
const base = `http://127.0.0.1:${port}`;

// Minimal fake Rider Garage RTDB so App ID pairing is tested without external network.
const fakeDriverDb = {
  "DRV-777": { name: "Younis Test", appId: "9874562", phone: "6900000001", bikeId: "BK-001" },
};
const mockFirebase = http.createServer((req, res) => {
  const url = new URL(req.url || "/", "http://127.0.0.1");
  if (url.pathname === "/drivers.json") {
    // Mirror the real RTDB REST behaviour: `print=silent` alone returns 204 with no body.
    if (url.searchParams.get("print") === "silent") {
      res.writeHead(204);
      res.end();
      return;
    }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(fakeDriverDb));
    return;
  }
  res.writeHead(404, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ error: "Not found" }));
});
await new Promise((resolve) => mockFirebase.listen(0, "127.0.0.1", resolve));
const mockFirebaseUrl = `http://127.0.0.1:${mockFirebase.address().port}`;

const child = spawn(process.execPath, [path.join(__dirname, "server.mjs")], {
  cwd: __dirname,
  env: {
    ...process.env,
    PORT: String(port),
    HOST: "127.0.0.1",
    DATA_DIR: dataDir,
    FIREBASE_MIRROR: "0",
    FIREBASE_DB_URL: mockFirebaseUrl,
    LOG_REQUESTS: "0",
  },
  stdio: ["ignore", "pipe", "pipe"],
});
let serverLogs = "";
child.stdout.on("data", (chunk) => { serverLogs += chunk.toString(); });
child.stderr.on("data", (chunk) => { serverLogs += chunk.toString(); });

async function waitForHealth() {
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${base}/health`);
      if (response.ok) return;
    } catch {
      // not ready yet
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Server did not become ready.\n${serverLogs}`);
}

async function api(method, route, { body, token } = {}) {
  const headers = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(`${base}${route}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let json = null;
  try {
    json = await response.json();
  } catch {
    json = null;
  }
  return { status: response.status, json };
}

const checks = [];
async function check(name, fn) {
  await fn();
  checks.push(name);
  console.log(`  ok - ${name}`);
}

async function run() {
  await waitForHealth();

  const email = "courier@couriertrack.local";
  const password = "123456";

  await check("health reports a healthy service without firebase mirror", async () => {
    const { status, json } = await api("GET", "/health");
    assert.equal(status, 200);
    assert.equal(json.ok, true);
    assert.equal(json.service, "couriertrack-backend");
    assert.equal(json.firebaseMirror, false);
  });

  await check("unknown route returns 404 JSON", async () => {
    const { status, json } = await api("GET", "/nope");
    assert.equal(status, 404);
    assert.equal(json.success, false);
  });

  await check("login rejects bad credentials with 401", async () => {
    const wrong = await api("POST", "/api/auth/login", { body: { email, password: "wrong-pass" } });
    assert.equal(wrong.status, 401);
    assert.equal(wrong.json.success, false);
    const missing = await api("POST", "/api/auth/login", { body: { email } });
    assert.equal(missing.status, 400);
  });

  let accessToken = "";
  let refreshToken = "";
  await check("login by email returns tokens and courier profile", async () => {
    const { status, json } = await api("POST", "/api/auth/login", { body: { email, password } });
    assert.equal(status, 200);
    assert.equal(json.success, true);
    assert.ok(json.data.access_token);
    assert.ok(json.data.refresh_token);
    assert.equal(json.data.expires_in, 3600);
    assert.equal(json.data.courier.id, "DRV-001");
    assert.equal(json.data.courier.name, "Nikos Papadopoulos");
    assert.equal(json.data.courier.email, email);
    assert.equal(json.data.courier.phone, "+306900000001");
    assert.equal(json.data.courier.vehicle, "Scooter");
    assert.equal(json.data.courier.password, undefined);
    assert.equal(json.data.courier.passwordHash, undefined);
    accessToken = json.data.access_token;
    refreshToken = json.data.refresh_token;
    const jwtPayload = JSON.parse(Buffer.from(accessToken.split(".")[1], "base64url").toString("utf8"));
    assert.equal(jwtPayload.sub, "DRV-001");
    assert.equal(jwtPayload.courier_id, "DRV-001");
    assert.ok(jwtPayload.exp > Math.floor(Date.now() / 1000));
  });

  await check("login by phone works and is case-insensitive for email", async () => {
    const byPhone = await api("POST", "/api/auth/login", { body: { phone: "+20 100 000 0002", password } });
    assert.equal(byPhone.status, 200);
    assert.equal(byPhone.json.data.courier.id, "DRV-002");
    const byEmail = await api("POST", "/api/auth/login", { body: { email: email.toUpperCase(), password } });
    assert.equal(byEmail.status, 200);
    assert.equal(byEmail.json.data.courier.id, "DRV-001");
  });

  await check("pair creates a courier from the Rider Garage Driver App ID without a password", async () => {
    const invalid = await api("POST", "/api/auth/pair", { body: { app_id: " " } });
    assert.equal(invalid.status, 422);
    const bad = await api("POST", "/api/auth/pair", { body: { app_id: "bad id!" } });
    assert.equal(bad.status, 422);

    const unknown = await api("POST", "/api/auth/pair", { body: { app_id: "0000000" } });
    assert.equal(unknown.status, 404);

    const paired = await api("POST", "/api/auth/pair", { body: { app_id: "9874562" } });
    assert.equal(paired.status, 200);
    assert.equal(paired.json.success, true);
    assert.ok(paired.json.data.access_token);
    assert.ok(paired.json.data.refresh_token);
    assert.equal(paired.json.data.courier.id, "DRV-777");
    assert.equal(paired.json.data.courier.name, "Younis Test");
    assert.equal(paired.json.data.courier.app_id, "9874562");
    assert.equal(paired.json.data.courier.passwordHash, undefined);

    // The issued token can use tracking endpoints for the paired driver.
    const history = await api("GET", "/api/tracking/sessions?page=1&page_size=20", {
      token: paired.json.data.access_token,
    });
    assert.equal(history.status, 200);
    assert.equal(history.json.data.total, 0);

    // Re-pairing uses the cached mapping (works even if the RTDB is unavailable).
    delete fakeDriverDb["DRV-777"];
    const again = await api("POST", "/api/auth/pair", { body: { app_id: "9874562" } });
    assert.equal(again.status, 200);
    assert.equal(again.json.data.courier.id, "DRV-777");
    // Unknown App ID is rejected with 404.
    const gone = await api("POST", "/api/auth/pair", { body: { app_id: "5555555" } });
    assert.equal(gone.status, 404);
  });

  await check("zero-touch auto link binds a device to the default courier without any App ID", async () => {
    // Restore the mock driver so the auto-link default resolves to it.
    fakeDriverDb["DRV-777"] = { name: "Younis Test", appId: "9874562", phone: "6900000001", bikeId: "BK-001" };

    // With exactly one driver configured, auto link needs no App ID at all.
    const linked = await api("POST", "/api/auth/auto", { body: { device_id: "dev-auto-1" } });
    assert.equal(linked.status, 200);
    assert.equal(linked.json.success, true);
    assert.equal(linked.json.data.courier.id, "DRV-777");
    assert.ok(linked.json.data.access_token);
    assert.ok(linked.json.data.refresh_token);

    // The issued token works for tracking endpoints.
    const history = await api("GET", "/api/tracking/sessions?page=1&page_size=20", {
      token: linked.json.data.access_token,
    });
    assert.equal(history.status, 200);

    // Same device relinks via the stored device mapping (works even if the driver list changed).
    delete fakeDriverDb["DRV-777"];
    const again = await api("POST", "/api/auth/auto", { body: { device_id: "dev-auto-1" } });
    assert.equal(again.status, 200);
    assert.equal(again.json.data.courier.id, "DRV-777");

    // An unknown device with no drivers configured is rejected clearly.
    const unknown = await api("POST", "/api/auth/auto", { body: { device_id: "dev-auto-2" } });
    assert.equal(unknown.status, 404);
  });

  await check("refresh rotates tokens and rejects the old refresh token", async () => {
    const refreshed = await api("POST", "/api/auth/refresh", { body: { refresh_token: refreshToken } });
    assert.equal(refreshed.status, 200);
    assert.ok(refreshed.json.data.access_token);
    assert.ok(refreshed.json.data.refresh_token);
    assert.notEqual(refreshed.json.data.refresh_token, refreshToken);
    const oldToken = refreshToken;
    refreshToken = refreshed.json.data.refresh_token;
    accessToken = refreshed.json.data.access_token;
    const reuse = await api("POST", "/api/auth/refresh", { body: { refresh_token: oldToken } });
    assert.equal(reuse.status, 401);
    const missing = await api("POST", "/api/auth/refresh", { body: {} });
    assert.equal(missing.status, 400);
  });

  await check("tracking endpoints require a bearer token", async () => {
    assert.equal((await api("POST", "/api/tracking/sessions/start", { body: { platform: "WOLT", device_id: "dev-1" } })).status, 401);
    assert.equal((await api("POST", "/api/tracking/location", { body: {} })).status, 401);
    assert.equal((await api("POST", "/api/tracking/sessions/end", { body: {} })).status, 401);
    assert.equal((await api("GET", "/api/tracking/sessions")).status, 401);
    const forged = await api("POST", "/api/tracking/sessions/start", {
      token: `${accessToken.split(".")[0]}.${accessToken.split(".")[1]}.forged`,
      body: { platform: "WOLT", device_id: "dev-1" },
    });
    assert.equal(forged.status, 401);
  });

  let sessionId = "";
  await check("start session validation and creation", async () => {
    const badPlatform = await api("POST", "/api/tracking/sessions/start", {
      token: accessToken,
      body: { platform: "GLovo", device_id: "dev-1" },
    });
    assert.equal(badPlatform.status, 422);
    const badDevice = await api("POST", "/api/tracking/sessions/start", {
      token: accessToken,
      body: { platform: "WOLT", device_id: "" },
    });
    assert.equal(badDevice.status, 422);

    const started = await api("POST", "/api/tracking/sessions/start", {
      token: accessToken,
      body: { platform: "WOLT", device_id: "device-abc" },
    });
    assert.equal(started.status, 200);
    assert.equal(started.json.success, true);
    assert.match(started.json.data.session_id, /^ses_/);
    assert.ok(!Number.isNaN(Date.parse(started.json.data.started_at)));
    assert.equal(started.json.data.platform, "WOLT");
    sessionId = started.json.data.session_id;

    const duplicate = await api("POST", "/api/tracking/sessions/start", {
      token: accessToken,
      body: { platform: "EFOOD", device_id: "device-abc" },
    });
    assert.equal(duplicate.status, 409);
  });

  await check("location validation rejects malformed fixes with 422", async () => {
    const cases = [
      { session_id: sessionId, latitude: 0, longitude: 0, accuracy: 10 },
      { session_id: sessionId, latitude: 91, longitude: 23.7, accuracy: 10 },
      { session_id: sessionId, latitude: 37.9, longitude: 23.7, accuracy: 0 },
      { session_id: sessionId, latitude: 37.9, longitude: 23.7, accuracy: 10, speed: "fast" },
      { latitude: 37.9, longitude: 23.7, accuracy: 10 },
      { session_id: "ses_missing", latitude: 37.9, longitude: 23.7, accuracy: 10 },
    ];
    for (const body of cases) {
      const response = await api("POST", "/api/tracking/location", { token: accessToken, body });
      assert.ok([410, 422].includes(response.status), `expected 410/422, got ${response.status}`);
      assert.equal(response.json.success, false);
      assert.equal(typeof response.json.message, "string");
    }
  });

  await check("accepted locations update distance, count and history", async () => {
    const first = await api("POST", "/api/tracking/location", {
      token: accessToken,
      body: {
        courier_id: "DRV-001",
        session_id: sessionId,
        platform: "WOLT",
        latitude: 37.9838,
        longitude: 23.7275,
        accuracy: 12.5,
        speed: 4.2,
        bearing: 180,
        altitude: 42,
        timestamp: new Date().toISOString(),
      },
    });
    assert.equal(first.status, 200);
    assert.equal(first.json.data.accepted, true);
    assert.equal(first.json.data.point_count, 1);
    assert.equal(first.json.data.distance_meters, 0);

    const second = await api("POST", "/api/tracking/location", {
      token: accessToken,
      body: {
        session_id: sessionId,
        latitude: 37.9848,
        longitude: 23.7275,
        accuracy: 10,
      },
    });
    assert.equal(second.status, 200);
    assert.equal(second.json.data.point_count, 2);
    assert.ok(second.json.data.distance_meters > 100 && second.json.data.distance_meters < 125);

    const wrongCourier = await api("POST", "/api/tracking/location", {
      token: accessToken,
      body: { courier_id: "DRV-999", session_id: sessionId, latitude: 37.99, longitude: 23.73, accuracy: 10 },
    });
    assert.equal(wrongCourier.status, 403);

    const history = await api("GET", "/api/tracking/sessions?page=1&page_size=20", { token: accessToken });
    assert.equal(history.status, 200);
    assert.equal(history.json.data.items.length, 1);
    const active = history.json.data.items[0];
    assert.equal(active.session_id, sessionId);
    assert.equal(active.ended_at, null);
    assert.equal(active.status, "active");
    assert.equal(active.point_count, 2);
    assert.equal(history.json.data.has_more, false);
  });

  await check("another courier cannot post to or end someone else's session", async () => {
    const otherLogin = await api("POST", "/api/auth/login", {
      body: { email: "ahmed@couriertrack.local", password },
    });
    const otherToken = otherLogin.json.data.access_token;
    const location = await api("POST", "/api/tracking/location", {
      token: otherToken,
      body: { session_id: sessionId, latitude: 37.99, longitude: 23.73, accuracy: 10 },
    });
    assert.equal(location.status, 403);
    const end = await api("POST", "/api/tracking/sessions/end", {
      token: otherToken,
      body: { session_id: sessionId },
    });
    assert.equal(end.status, 403);
  });

  await check("end session finalizes duration and rejects further locations with 410", async () => {
    const ended = await api("POST", "/api/tracking/sessions/end", {
      token: accessToken,
      body: { session_id: sessionId },
    });
    assert.equal(ended.status, 200);
    assert.equal(ended.json.data.session_id, sessionId);
    assert.ok(!Number.isNaN(Date.parse(ended.json.data.ended_at)));
    assert.equal(typeof ended.json.data.duration_seconds, "number");
    assert.ok(ended.json.data.distance_meters > 100);

    const again = await api("POST", "/api/tracking/sessions/end", {
      token: accessToken,
      body: { session_id: sessionId },
    });
    assert.equal(again.status, 410);

    const late = await api("POST", "/api/tracking/location", {
      token: accessToken,
      body: { session_id: sessionId, latitude: 37.99, longitude: 23.73, accuracy: 10 },
    });
    assert.equal(late.status, 410);

    const unknown = await api("POST", "/api/tracking/sessions/end", {
      token: accessToken,
      body: { session_id: "ses_unknown" },
    });
    assert.equal(unknown.status, 404);
  });

  await check("a new session can start after the previous one ended and paging works", async () => {
    const started = await api("POST", "/api/tracking/sessions/start", {
      token: accessToken,
      body: { platform: "EFOOD", device_id: "device-abc" },
    });
    assert.equal(started.status, 200);
    const secondSessionId = started.json.data.session_id;
    assert.notEqual(secondSessionId, sessionId);
    await api("POST", "/api/tracking/location", {
      token: accessToken,
      body: { session_id: secondSessionId, latitude: 37.9755, longitude: 23.7348, accuracy: 8 },
    });
    const ended = await api("POST", "/api/tracking/sessions/end", {
      token: accessToken,
      body: { session_id: secondSessionId },
    });
    assert.equal(ended.status, 200);

    const page1 = await api("GET", "/api/tracking/sessions?page=1&page_size=1", { token: accessToken });
    assert.equal(page1.status, 200);
    assert.equal(page1.json.data.items.length, 1);
    assert.equal(page1.json.data.items[0].session_id, secondSessionId);
    assert.equal(page1.json.data.items[0].status, "completed");
    assert.equal(page1.json.data.total, 2);
    assert.equal(page1.json.data.has_more, true);

    const page2 = await api("GET", "/api/tracking/sessions?page=2&page_size=1", { token: accessToken });
    assert.equal(page2.json.data.items.length, 1);
    assert.equal(page2.json.data.items[0].session_id, sessionId);
    assert.equal(page2.json.data.has_more, false);

    const clamped = await api("GET", "/api/tracking/sessions?page=0&page_size=9999", { token: accessToken });
    assert.equal(clamped.status, 200);
    assert.equal(clamped.json.data.page, 1);
    assert.equal(clamped.json.data.page_size, 100);
  });

  await check("no-app automation event links by App ID + phone and drives a full session", async () => {
    // Added late so the auto-link check above still sees exactly one configured driver.
    fakeDriverDb["DRV-888"] = { name: "Automation Test", appId: "2222222", phone: "6900000002" };
    const identity = { app_id: "2222222", phone: "+30 6900000002", device_id: "android-macro" };

    const missing = await api("POST", "/api/automation/event", {
      body: { app_id: "2222222", event: "start" },
    });
    assert.equal(missing.status, 422);

    const unknown = await api("POST", "/api/automation/event", {
      body: { ...identity, app_id: "0000000" },
    });
    assert.equal(unknown.status, 404);

    const started = await api("POST", "/api/automation/event", {
      body: { ...identity, event: "start", platform: "EFOOD" },
    });
    assert.equal(started.status, 200);
    assert.equal(started.json.data.platform, "EFOOD");
    assert.equal(started.json.data.courier_id, "DRV-888");

    const location = await api("POST", "/api/automation/event", {
      body: {
        ...identity,
        event: "location",
        latitude: 37.9838,
        longitude: 23.7275,
        accuracy: 12,
      },
    });
    assert.equal(location.status, 200);
    assert.equal(location.json.data.accepted, true);
    assert.equal(location.json.data.point_count, 1);

    const ended = await api("POST", "/api/automation/event", {
      body: { ...identity, event: "end" },
    });
    assert.equal(ended.status, 200);

    const orphan = await api("POST", "/api/automation/event", {
      body: { ...identity, event: "location", latitude: 37.98, longitude: 23.72, accuracy: 10 },
    });
    assert.equal(orphan.status, 409);

    const badEvent = await api("POST", "/api/automation/event", {
      body: { ...identity, event: "dance" },
    });
    assert.equal(badEvent.status, 422);

    // The automation driver's session must not leak into the Android driver's history.
    const history = await api("GET", "/api/tracking/sessions?page=1&page_size=20", {
      token: accessToken,
    });
    assert.equal(history.json.data.total, 2);
    delete fakeDriverDb["DRV-888"];
  });

  await check("state persists across a server restart", async () => {
    child.kill("SIGTERM");
    await new Promise((resolve) => child.once("exit", resolve));
    const restarted = spawn(process.execPath, [path.join(__dirname, "server.mjs")], {
      cwd: __dirname,
      env: { ...process.env, PORT: String(port), HOST: "127.0.0.1", DATA_DIR: dataDir, LOG_REQUESTS: "0", FIREBASE_MIRROR: "0", FIREBASE_DB_URL: mockFirebaseUrl },
      stdio: ["ignore", "pipe", "pipe"],
    });
    try {
      await waitForHealth();
      const history = await api("GET", "/api/tracking/sessions?page=1&page_size=20", { token: accessToken });
      assert.equal(history.status, 200);
      assert.equal(history.json.data.items.length, 2);
      const login = await api("POST", "/api/auth/login", { body: { email, password } });
      assert.equal(login.status, 200);
    } finally {
      restarted.kill("SIGTERM");
      await new Promise((resolve) => restarted.once("exit", resolve));
    }
  });

  console.log(`\nAll ${checks.length} backend smoke checks passed.`);
}

try {
  await run();
} catch (error) {
  console.error("\nBackend smoke test FAILED:", error);
  if (serverLogs) console.error("--- server logs ---\n" + serverLogs);
  process.exitCode = 1;
} finally {
  try { child.kill("SIGKILL"); } catch { /* already exited */ }
  try { mockFirebase.close(); } catch { /* ignore */ }
  try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch { /* ignore */ }
}
