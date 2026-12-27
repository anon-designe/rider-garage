import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { FakeRtdb } from "./fake-rtdb";
import { handleAttendanceSummary, summarizeAttendance } from "../src/lib/attendance-summary";
import { handleLogin, SESSION_COOKIE } from "../src/lib/web-auth";

const rtdb = new FakeRtdb();
rtdb.install();
test.after(() => rtdb.restore());

const PASSWORD = "TestPass123!";

function makePasswordHash(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto
    .pbkdf2Sync(password, Buffer.from(salt, "hex"), 210_000, 32, "sha256")
    .toString("hex");
  return `pbkdf2-sha256$210000$${salt}$${derived}`;
}

const passwordHash = makePasswordHash(PASSWORD);

function user(username: string, role: string, extra: Record<string, unknown> = {}) {
  return {
    name: username,
    username,
    password: passwordHash,
    email: `${username}@example.com`,
    phone: "",
    role,
    ...extra,
  };
}

async function cookieFor(username: string, ip: string): Promise<string> {
  const res = await handleLogin(
    new Request("http://localhost:3000/api/web-auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": ip },
      body: JSON.stringify({ username, password: PASSWORD }),
    }),
  );
  assert.equal(res.status, 200);
  const header = res.headers.get("set-cookie") || "";
  const part = header.split(";").find((p) => p.trim().startsWith(`${SESSION_COOKIE}=`));
  assert.ok(part);
  return part.trim();
}

test("summarizeAttendance aggregates totals, open shifts and last-7-day sessions", () => {
  const now = Date.UTC(2026, 11, 27, 12, 0, 0);
  const twoHoursAgo = new Date(now - 2 * 3_600_000).toISOString();
  const tenDaysAgo = new Date(now - 10 * 24 * 3_600_000).toISOString();
  const oldClosed = new Date(now - 10 * 24 * 3_600_000 + 3_600_000).toISOString();

  const summary = summarizeAttendance(
    {
      A1: { driverId: "D1", clockIn: twoHoursAgo, clockOut: null, ordersDelivered: 4, rating: 5 },
      A2: { driverId: "D1", clockIn: tenDaysAgo, clockOut: oldClosed, ordersDelivered: 2, rating: 4 },
      B1: { driverId: "D2", clockIn: twoHoursAgo, clockOut: new Date(now - 3_600_000).toISOString(), ordersDelivered: 6, rating: 4 },
      BAD: null,
      MESSY: { driverId: "D2", clockIn: "not-a-date", clockOut: null, ordersDelivered: "x", rating: null },
      ORPHAN: { clockIn: twoHoursAgo, clockOut: null, ordersDelivered: 1, rating: 3 },
    },
    now,
  );

  assert.equal(summary.totalRecords, 5);
  assert.equal(summary.totalOrders, 13);
  assert.equal(summary.averageRating, (5 + 4 + 4 + 0 + 3) / 5);

  const d1 = summary.byDriver["D1"];
  assert.equal(d1.records, 2);
  assert.equal(d1.sessions, 1);
  assert.equal(d1.totalOrders, 6);
  assert.equal(d1.avgRating, 4.5);
  assert.equal(d1.active, true);
  assert.equal(d1.completedLast7Days, 0);
  assert.ok(Math.abs(d1.totalHours - 3) < 0.01);

  const d2 = summary.byDriver["D2"];
  assert.equal(d2.records, 2);
  assert.equal(d2.sessions, 1);
  assert.equal(d2.totalOrders, 6);
  assert.equal(d2.active, true); // the malformed open record still marks active like the UI did
  assert.equal(d2.completedLast7Days, 1);

  // D1's closed session is older than 7 days; only B1 and the open ORPHAN are recent,
  // and recentCompleted only contains completed sessions.
  assert.deepEqual(summary.recentCompleted.map((r) => r.id), ["B1"]);
  assert.equal(summary.recentCompleted[0].ordersDelivered, 6);
  assert.equal(summary.byDriver[""].records, 1);
});

test("summarizeAttendance handles empty data", () => {
  const summary = summarizeAttendance(null, 1000);
  assert.equal(summary.totalRecords, 0);
  assert.equal(summary.totalOrders, 0);
  assert.equal(summary.totalHours, 0);
  assert.equal(summary.averageRating, 0);
  assert.deepEqual(summary.byDriver, {});
  assert.deepEqual(summary.recentCompleted, []);
  assert.equal(summary.generatedAtMs, 1000);
});

test("attendance summary endpoint enforces auth and attendance permission", async () => {
  rtdb.store = {
    users: {
      "USR-ADMIN": user("admin", "admin"),
      "USR-OBS": user("obs", "observer"),
      "USR-NOPERM": user("noperm", "observer", {
        customPermissions: {
          canViewDashboard: false,
          canViewReports: false,
          canViewDrivers: false,
          canClockDriver: false,
        },
      }),
    },
    attendance: {
      "ATT-1": { driverId: "DRV-1", clockIn: new Date().toISOString(), clockOut: null, ordersDelivered: 3, rating: 5 },
    },
  };

  const unauth = await handleAttendanceSummary(new Request("http://localhost:3000/api/data/attendance-summary"));
  assert.equal(unauth.status, 401);

  const adminCookie = await cookieFor("admin", "10.5.0.1");
  const ok = await handleAttendanceSummary(
    new Request("http://localhost:3000/api/data/attendance-summary", {
      headers: { cookie: adminCookie },
    }),
  );
  assert.equal(ok.status, 200);
  const body = (await ok.json()) as { success: boolean; summary: { totalRecords: number; byDriver: Record<string, { active: boolean }> } };
  assert.equal(body.success, true);
  assert.equal(body.summary.totalRecords, 1);
  assert.equal(body.summary.byDriver["DRV-1"].active, true);

  const nopermCookie = await cookieFor("noperm", "10.5.0.2");
  const denied = await handleAttendanceSummary(
    new Request("http://localhost:3000/api/data/attendance-summary", {
      headers: { cookie: nopermCookie },
    }),
  );
  assert.equal(denied.status, 403);
});
