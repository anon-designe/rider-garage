import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { FakeRtdb } from "./fake-rtdb";
import {
  handleLogin,
  handleLogout,
  handleSession,
  handleSetup,
  handleSetupStatus,
  handleVerifyPassword,
  readSessionUser,
  SESSION_COOKIE,
} from "../src/lib/web-auth";
import { hashPassword, isHashedPassword, needsPasswordRehash, verifyPassword } from "../src/lib/crypto";

const rtdb = new FakeRtdb();
rtdb.install();
test.after(() => rtdb.restore());

function resetStore(): void {
  rtdb.store = { users: {} };
  rtdb.requests = [];
}

function request(
  path: string,
  options: { method?: string; body?: unknown; headers?: Record<string, string> } = {},
): Request {
  return new Request(`http://localhost:3000${path}`, {
    method: options.method || "POST",
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
}

function sessionCookieFrom(response: Response): string {
  const header = response.headers.get("set-cookie") || "";
  const prefix = `${SESSION_COOKIE}=`;
  const part = header.split(";").find((p) => p.trim().startsWith(prefix));
  return part ? part.trim() : "";
}

async function login(username: string, password: string, ip = "10.0.0.1", rememberMe = false) {
  return handleLogin(
    request("/api/web-auth/login", {
      body: { username, password, rememberMe },
      headers: { "x-forwarded-for": ip },
    }),
  );
}

test("password hashing produces PBKDF2 hashes and verifies legacy formats", async () => {
  const hash = await hashPassword("TestPass123!");
  assert.match(hash, /^pbkdf2-sha256\$210000\$[0-9a-f]{32}\$[0-9a-f]{64}$/);
  assert.equal(isHashedPassword(hash), true);
  assert.equal(needsPasswordRehash(hash), false);
  assert.equal(await verifyPassword("TestPass123!", hash), true);
  assert.equal(await verifyPassword("wrong", hash), false);

  const salt = crypto.randomBytes(16).toString("hex");
  const legacy = `${salt}:${crypto.createHash("sha256").update("secret" + salt).digest("hex")}`;
  assert.equal(isHashedPassword(legacy), true);
  assert.equal(needsPasswordRehash(legacy), true);
  assert.equal(await verifyPassword("secret", legacy), true);
  assert.equal(await verifyPassword("nope", legacy), false);
  assert.equal(await verifyPassword("x", "not-a-valid-format"), false);
});

test("setup is only allowed once and creates a hashed admin with HttpOnly cookie", async () => {
  resetStore();

  const statusBefore = await (await handleSetupStatus()).json();
  assert.equal(statusBefore.needsSetup, true);

  const bad = await handleSetup(request("/api/web-auth/setup", { body: { name: "A", username: "ab", password: "short" } }));
  assert.equal(bad.status, 400);

  const res = await handleSetup(
    request("/api/web-auth/setup", {
      body: { name: "Admin One", username: "admin", email: "a@example.com", phone: "123", password: "TestPass123!" },
    }),
  );
  assert.equal(res.status, 200);
  const payload = (await res.json()) as { success: boolean; user: Record<string, unknown> };
  assert.equal(payload.success, true);
  assert.equal(payload.user.role, "admin");
  assert.equal("password" in payload.user, false);
  const cookieHeader = res.headers.get("set-cookie") || "";
  assert.match(cookieHeader, /HttpOnly/);
  assert.match(cookieHeader, /SameSite=Lax/);

  const stored = rtdb.getValue("users/USR-001") as Record<string, unknown>;
  assert.match(String(stored.password), /^pbkdf2-sha256\$210000\$/);

  const statusAfter = await (await handleSetupStatus()).json();
  assert.equal(statusAfter.needsSetup, false);

  const again = await handleSetup(
    request("/api/web-auth/setup", {
      body: { name: "Second", username: "second", password: "TestPass123!" },
    }),
  );
  assert.equal(again.status, 409);

  const cookie = sessionCookieFrom(res);
  const sessionRes = await handleSession(request("/api/web-auth/session", { method: "GET", headers: { cookie } }));
  const sessionBody = (await sessionRes.json()) as { success: boolean; user: { id: string } };
  assert.equal(sessionBody.success, true);
  assert.equal(sessionBody.user.id, "USR-001");

  const read = await readSessionUser(request("/api/data/read", { method: "GET", headers: { cookie } }));
  assert.equal(read?.userId, "USR-001");
  assert.equal("password" in (read?.user || {}), false);
});

test("login validates credentials, upgrades legacy hashes, and logout revokes the session", async () => {
  resetStore();
  const salt = crypto.randomBytes(16).toString("hex");
  const legacyHash = `${salt}:${crypto.createHash("sha256").update("LegacyPass1!" + salt).digest("hex")}`;
  rtdb.setValue("users/USR-LEGACY", {
    name: "Legacy User",
    username: "legacy",
    password: legacyHash,
    email: "",
    phone: "",
    role: "observer",
  });

  const wrong = await login("legacy", "wrong-password", "10.1.1.1");
  assert.equal(wrong.status, 401);

  const ok = await login("legacy", "LegacyPass1!", "10.1.1.1");
  assert.equal(ok.status, 200);
  const body = (await ok.json()) as { success: boolean; user: { username: string } };
  assert.equal(body.user.username, "legacy");
  const upgraded = rtdb.getValue("users/USR-LEGACY/password") as string;
  assert.match(upgraded, /^pbkdf2-sha256\$210000\$/);

  const cookie = sessionCookieFrom(ok);
  assert.ok(cookie.startsWith(`${SESSION_COOKIE}=`));
  assert.equal(await readSessionUser(request("/", { headers: { cookie } })) !== null, true);

  const logout = await handleLogout(request("/api/web-auth/logout", { headers: { cookie } }));
  assert.equal(logout.status, 200);
  assert.match(logout.headers.get("set-cookie") || "", /Max-Age=0/);
  assert.equal(await readSessionUser(request("/", { headers: { cookie } })), null);

  const loginAfterUpgrade = await login("legacy", "LegacyPass1!", "10.1.1.2");
  assert.equal(loginAfterUpgrade.status, 200);
  const rememberCookie = sessionCookieFrom(loginAfterUpgrade);
  const storedSession = await readSessionUser(request("/", { headers: { cookie: rememberCookie } }));
  assert.equal(storedSession?.user.id, "USR-LEGACY");
});

test("session cookie is marked Secure behind HTTPS", async () => {
  resetStore();
  await handleSetup(
    request("/api/web-auth/setup", {
      body: { name: "Admin", username: "admin", password: "TestPass123!" },
    }),
  );
  const res = await handleLogin(
    request("/api/web-auth/login", {
      body: { username: "admin", password: "TestPass123!" },
      headers: { "x-forwarded-proto": "https", "x-forwarded-for": "10.2.2.2" },
    }),
  );
  assert.equal(res.status, 200);
  assert.match(res.headers.get("set-cookie") || "", /Secure/);
});

test("failed logins are counted in RTDB and lock out the identity", async () => {
  resetStore();
  await handleSetup(
    request("/api/web-auth/setup", {
      body: { name: "Admin", username: "admin", password: "TestPass123!" },
    }),
  );
  const ip = "10.9.9.9";
  for (let i = 0; i < 4; i++) {
    const res = await login("admin", "wrong", ip);
    assert.equal(res.status, 401, `attempt ${i + 1}`);
  }
  const fifth = await login("admin", "wrong", ip);
  assert.equal(fifth.status, 429);
  const locked = (await fifth.json()) as { message: string };
  assert.match(locked.message, /Too many failed attempts/);

  // Even the correct password is refused while locked out.
  const blocked = await login("admin", "TestPass123!", ip);
  assert.equal(blocked.status, 429);

  // A different IP is unaffected.
  const otherIp = await login("admin", "TestPass123!", "10.9.9.10");
  assert.equal(otherIp.status, 200);

  // Expiring the stored lockout allows login again.
  const bucketKey = crypto.createHash("sha256").update(`login:${ip}|admin`).digest("hex");
  const record = rtdb.getValue(`couriertrack/webAuthAttempts/${bucketKey}`) as Record<string, unknown>;
  assert.equal(Number(record.count), 5);
  rtdb.setValue(`couriertrack/webAuthAttempts/${bucketKey}/lockedUntilMs`, Date.now() - 1);
  const unlocked = await login("admin", "TestPass123!", ip);
  assert.equal(unlocked.status, 200);
});

test("verify-password checks the current session user and locks repeated failures", async () => {
  resetStore();
  await handleSetup(
    request("/api/web-auth/setup", {
      body: { name: "Admin", username: "admin", password: "TestPass123!" },
    }),
  );
  const loginRes = await login("admin", "TestPass123!", "10.3.3.3");
  const cookie = sessionCookieFrom(loginRes);

  const noSession = await handleVerifyPassword(
    request("/api/web-auth/verify-password", { body: { password: "TestPass123!" } }),
  );
  assert.equal(noSession.status, 401);

  const wrong = await handleVerifyPassword(
    request("/api/web-auth/verify-password", {
      body: { password: "bad" },
      headers: { cookie, "x-forwarded-for": "10.3.3.3" },
    }),
  );
  assert.equal(wrong.status, 401);

  const ok = await handleVerifyPassword(
    request("/api/web-auth/verify-password", {
      body: { password: "TestPass123!" },
      headers: { cookie, "x-forwarded-for": "10.3.3.3" },
    }),
  );
  assert.equal(ok.status, 200);
  const okBody = (await ok.json()) as { success: boolean };
  assert.equal(okBody.success, true);

  for (let i = 0; i < 5; i++) {
    const fail = await handleVerifyPassword(
      request("/api/web-auth/verify-password", {
        body: { password: "bad" },
        headers: { cookie, "x-forwarded-for": "10.3.3.3" },
      }),
    );
    if (i === 4) assert.equal(fail.status, 429);
  }
});
