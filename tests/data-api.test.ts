import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { FakeRtdb } from "./fake-rtdb";
import { handleDataRead, handleDataStream, handleDataWrite } from "../src/lib/data-api";
import { handleLogin, SESSION_COOKIE } from "../src/lib/web-auth";
import { POST as moveUser } from "../src/app/api/users/move/route";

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

function baseUser(role: string, username: string, extra: Record<string, unknown> = {}) {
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

function seed(preserveAuth = false): void {
  const auth = preserveAuth ? ((rtdb.store.couriertrack as Record<string, unknown>) ?? {}) : {};
  rtdb.store = {
    users: {
      "USR-ADMIN": baseUser("admin", "admin"),
      "USR-OBS": baseUser("observer", "obs"),
      "USR-GARAGE": baseUser("garage", "garage", { garageId: "GRG-1" }),
      "USR-SUP": baseUser("supervisor", "sup"),
    },
    drivers: {
      "DRV-1": { name: "Driver One", garageId: "GRG-1", bikeId: null },
    },
    bikes: {
      "BK-1": { name: "Bike One", garageId: "GRG-1", driverId: null },
    },
    garages: {
      "GRG-1": { name: "Garage One", capacity: 10 },
    },
    deliveryCategories: {
      "DC-1": { name: "Efood", color: "#f84444" },
    },
    attendance: {
      "ATT-1": { driverId: "DRV-1", clockIn: 1000, clockOut: null },
    },
    couriertrack: auth,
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
  assert.equal(res.status, 200, `login for ${username}`);
  const header = res.headers.get("set-cookie") || "";
  const part = header.split(";").find((p) => p.trim().startsWith(`${SESSION_COOKIE}=`));
  assert.ok(part);
  return part.trim();
}

seed();

let adminCookie = "";
let obsCookie = "";
let garageCookie = "";
let supCookie = "";

test.before(async () => {
  adminCookie = await cookieFor("admin", "10.0.0.1");
  obsCookie = await cookieFor("obs", "10.0.0.2");
  garageCookie = await cookieFor("garage", "10.0.0.3");
  supCookie = await cookieFor("sup", "10.0.0.4");
});

function readRequest(path: string, cookie?: string, extra = ""): Request {
  return new Request(`http://localhost:3000/api/data/read?path=${encodeURIComponent(path)}${extra}`, {
    method: "GET",
    headers: cookie ? { cookie } : {},
  });
}

function writeRequest(payload: unknown, cookie?: string): Request {
  return new Request("http://localhost:3000/api/data/write", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(cookie ? { cookie } : {}),
    },
    body: typeof payload === "string" ? payload : JSON.stringify(payload),
  });
}

function streamRequest(path: string, cookie?: string): Request {
  return new Request(`http://localhost:3000/api/data/stream?path=${encodeURIComponent(path)}`, {
    method: "GET",
    headers: cookie ? { cookie } : {},
  });
}

function moveRequest(body: unknown, cookie?: string): Request {
  return new Request("http://localhost:3000/api/users/move", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(cookie ? { cookie } : {}),
    },
    body: JSON.stringify(body),
  });
}

test("all data endpoints reject unauthenticated requests", async () => {
  assert.equal((await handleDataRead(readRequest("drivers"))).status, 401);
  assert.equal(
    (await handleDataWrite(writeRequest({ path: "drivers/DRV-1", op: "update", value: { name: "x" } }))).status,
    401,
  );
  assert.equal((await handleDataStream(streamRequest("drivers"))).status, 401);
});

test("reads are role-checked and user passwords are never returned", async () => {
  const adminUsers = await handleDataRead(readRequest("users", adminCookie));
  assert.equal(adminUsers.status, 200);
  const adminText = await adminUsers.text();
  assert.equal(adminText.includes("password"), false);
  assert.equal(adminText.includes(passwordHash.slice(0, 20)), false);
  const adminBody = JSON.parse(adminText) as { success: boolean; value: Record<string, Record<string, unknown>> };
  assert.equal(adminBody.success, true);
  assert.equal(adminBody.value["USR-ADMIN"].username, "admin");

  const single = await handleDataRead(readRequest("users/USR-OBS", obsCookie));
  assert.equal(single.status, 200);
  const singleText = await single.text();
  assert.equal(singleText.includes("password"), false);
  assert.equal(JSON.parse(singleText).value.username, "obs");

  // Direct path targeting the password field must not leak the hash.
  const passwordPath = await handleDataRead(readRequest("users/USR-OBS/password", adminCookie));
  assert.equal(passwordPath.status, 200);
  assert.equal((await passwordPath.json()).value, null);

  assert.equal((await handleDataRead(readRequest("drivers", obsCookie))).status, 200);
  assert.equal((await handleDataRead(readRequest("unknownRoot", adminCookie))).status, 403);
  assert.equal((await handleDataRead(readRequest("couriertrack/webSessions", adminCookie))).status, 403);
  assert.equal((await handleDataRead(readRequest("../secrets", adminCookie))).status, 400);
});

test("observer and supervisor cannot write or remove data", async () => {
  const observerEdit = await handleDataWrite(
    writeRequest(
      { path: "drivers/DRV-1", op: "update", value: { name: "Hacked" } },
      obsCookie,
    ),
  );
  assert.equal(observerEdit.status, 403);
  assert.equal((rtdb.getValue("drivers/DRV-1") as Record<string, unknown>).name, "Driver One");

  // Regression: remove must be authorized too (it used to run before the ACL check).
  const observerRemove = await handleDataWrite(
    writeRequest({ path: "attendance/ATT-1", op: "remove" }, obsCookie),
  );
  assert.equal(observerRemove.status, 403);
  assert.ok(rtdb.getValue("attendance/ATT-1"));

  const supervisorRemove = await handleDataWrite(
    writeRequest({ path: "drivers/DRV-1", op: "remove" }, supCookie),
  );
  assert.equal(supervisorRemove.status, 403);
  assert.ok(rtdb.getValue("drivers/DRV-1"));

  const observerUserWrite = await handleDataWrite(
    writeRequest({ path: "users/USR-OBS", op: "update", value: { role: "admin" } }, obsCookie),
  );
  assert.equal(observerUserWrite.status, 403);
  assert.equal((rtdb.getValue("users/USR-OBS") as Record<string, unknown>).role, "observer");
});

test("garage role can clock attendance but cannot edit fleet entities", async () => {
  const clock = await handleDataWrite(
    writeRequest(
      {
        path: "attendance/ATT-2",
        op: "set",
        value: { driverId: "DRV-1", clockIn: 2000, clockOut: null },
      },
      garageCookie,
    ),
  );
  assert.equal(clock.status, 200);
  assert.equal((rtdb.getValue("attendance/ATT-2") as Record<string, unknown>).driverId, "DRV-1");

  const editDriver = await handleDataWrite(
    writeRequest({ path: "drivers/DRV-1", op: "update", value: { name: "Nope" } }, garageCookie),
  );
  assert.equal(editDriver.status, 403);
});

test("admin can write, update and remove data with validation", async () => {
  const patch = await handleDataWrite(
    writeRequest({ path: "drivers/DRV-1", op: "update", value: { name: "Updated" } }, adminCookie),
  );
  assert.equal(patch.status, 200);
  const driver = rtdb.getValue("drivers/DRV-1") as Record<string, unknown>;
  assert.equal(driver.name, "Updated");
  assert.equal(driver.garageId, "GRG-1");

  const setCat = await handleDataWrite(
    writeRequest(
      { path: "deliveryCategories/DC-2", op: "set", value: { name: "Wolt", color: "#00aaee" } },
      adminCookie,
    ),
  );
  assert.equal(setCat.status, 200);
  assert.equal((rtdb.getValue("deliveryCategories/DC-2") as Record<string, unknown>).name, "Wolt");

  const remove = await handleDataWrite(
    writeRequest({ path: "deliveryCategories/DC-1", op: "remove" }, adminCookie),
  );
  assert.equal(remove.status, 200);
  assert.equal(rtdb.getValue("deliveryCategories/DC-1"), undefined);

  const invalidOp = await handleDataWrite(
    writeRequest({ path: "drivers/DRV-1", op: "merge", value: { name: "x" } }, adminCookie),
  );
  assert.equal(invalidOp.status, 400);

  const primitive = await handleDataWrite(
    writeRequest({ path: "drivers/DRV-1/name", op: "set", value: "x" }, adminCookie),
  );
  assert.equal(primitive.status, 400);

  const badJson = await handleDataWrite(writeRequest("{not json", adminCookie));
  assert.equal(badJson.status, 400);

  const badPath = await handleDataWrite(
    writeRequest({ path: "../users", op: "remove" }, adminCookie),
  );
  assert.equal(badPath.status, 400);

  const missingPath = await handleDataWrite(
    writeRequest({ path: "", op: "set", value: { a: 1 } }, adminCookie),
  );
  assert.equal(missingPath.status, 400);
});

test("user writes reject plain-text passwords and accept hashed ones", async () => {
  const plain = await handleDataWrite(
    writeRequest({ path: "users/USR-OBS", op: "update", value: { password: "plain-password" } }, adminCookie),
  );
  assert.equal(plain.status, 400);
  assert.equal((rtdb.getValue("users/USR-OBS") as Record<string, unknown>).password, passwordHash);

  const newHash = makePasswordHash("AnotherPass456!");
  const hashed = await handleDataWrite(
    writeRequest({ path: "users/USR-OBS", op: "update", value: { password: newHash } }, adminCookie),
  );
  assert.equal(hashed.status, 200);
  assert.equal((rtdb.getValue("users/USR-OBS") as Record<string, unknown>).password, newHash);
});

test("attendance read supports server-side query filtering", async () => {
  seed(true);
  rtdb.setValue("attendance/ATT-2", { driverId: "DRV-1", clockIn: 2000, clockOut: null });
  rtdb.setValue("attendance/ATT-3", { driverId: "DRV-2", clockIn: 3000, clockOut: 3500 });

  const latest = await handleDataRead(
    readRequest("attendance", adminCookie, "&orderBy=clockIn&limitToLast=2"),
  );
  assert.equal(latest.status, 200);
  const body = (await latest.json()) as { value: Record<string, unknown> };
  assert.deepEqual(Object.keys(body.value).sort(), ["ATT-2", "ATT-3"]);
});

test("stream sends sanitized SSE snapshots and enforces access", async () => {
  seed(true);
  const denied = await handleDataStream(streamRequest("couriertrack/webSessions", obsCookie));
  assert.equal(denied.status, 403);

  const res = await handleDataStream(streamRequest("users", obsCookie));
  assert.equal(res.status, 200);
  assert.match(res.headers.get("Content-Type") || "", /text\/event-stream/);
  const text = await res.text();
  assert.match(text, /event: value/);
  assert.match(text, /"username":"obs"/);
  assert.equal(text.includes("password"), false);
  assert.equal(text.includes(passwordHash.slice(0, 20)), false);
});

test("moving a user preserves secrets, enforces manage-users and protects admins", async () => {
  seed(true);

  const forbidden = await moveUser(moveRequest({ oldId: "USR-GARAGE", newId: "USR-GARAGE-NEW" }, obsCookie));
  assert.equal(forbidden.status, 403);
  assert.ok(rtdb.getValue("users/USR-GARAGE"));

  const moveAdmin = await moveUser(moveRequest({ oldId: "USR-ADMIN", newId: "USR-ADMIN-2" }, adminCookie));
  assert.equal(moveAdmin.status, 403);
  assert.ok(rtdb.getValue("users/USR-ADMIN"));

  const missing = await moveUser(moveRequest({ oldId: "USR-NONE", newId: "USR-NEW" }, adminCookie));
  assert.equal(missing.status, 404);

  const invalid = await moveUser(moveRequest({ oldId: "USR-OBS", newId: "../bad" }, adminCookie));
  assert.equal(invalid.status, 400);

  const same = await moveUser(moveRequest({ oldId: "USR-OBS", newId: "USR-OBS" }, adminCookie));
  assert.equal(same.status, 400);

  const moved = await moveUser(moveRequest({ oldId: "USR-OBS", newId: "USR-OBS-2" }, adminCookie));
  assert.equal(moved.status, 200);
  const movedBody = (await moved.json()) as { success: boolean; garageId: string | null };
  assert.equal(movedBody.success, true);
  assert.equal(movedBody.garageId, null);
  assert.equal(rtdb.getValue("users/USR-OBS"), undefined);
  assert.equal((rtdb.getValue("users/USR-OBS-2") as Record<string, unknown>).password, passwordHash);

  const conflict = await moveUser(moveRequest({ oldId: "USR-SUP", newId: "USR-OBS-2" }, adminCookie));
  assert.equal(conflict.status, 409);
  assert.ok(rtdb.getValue("users/USR-SUP"));

  const movedGarage = await moveUser(
    moveRequest({ oldId: "USR-GARAGE", newId: "USR-GARAGE-2" }, adminCookie),
  );
  assert.equal(movedGarage.status, 200);
  assert.equal(((await movedGarage.json()) as { garageId: string | null }).garageId, "GRG-1");
});
