import test from "node:test";
import assert from "node:assert/strict";
import { checkDataAccess, sanitizeDataForPath } from "../src/lib/data-acl";
import { resolvePermissions, ROLE_PERMISSIONS } from "../src/lib/permissions";
import type { PublicUser } from "../src/lib/web-auth";

function user(role: string, id = "USR-TEST", customPermissions?: Record<string, boolean>): PublicUser {
  return {
    id,
    name: "Test",
    username: "test",
    email: "test@example.com",
    phone: "",
    role,
    customPermissions: customPermissions ?? null,
  };
}

test("role permission matrix defaults match expected capabilities", () => {
  assert.equal(ROLE_PERMISSIONS.admin.canManageUsers, true);
  assert.equal(ROLE_PERMISSIONS.admin.canEdit, true);
  assert.equal(ROLE_PERMISSIONS.supervisor.canEdit, false);
  assert.equal(ROLE_PERMISSIONS.supervisor.canViewReports, true);
  assert.equal(ROLE_PERMISSIONS.observer.canViewReports, false);
  assert.equal(ROLE_PERMISSIONS.observer.canEdit, false);
  assert.equal(ROLE_PERMISSIONS.garage.canClockDriver, true);
  assert.equal(ROLE_PERMISSIONS.garage.canViewDrivers, false);
});

test("custom permissions override role defaults", () => {
  const p = resolvePermissions("observer", { canEdit: true, canViewReports: true });
  assert.equal(p.canEdit, true);
  assert.equal(p.canViewReports, true);
  assert.equal(p.canManageUsers, false);
  const unknown = resolvePermissions("does-not-exist");
  assert.equal(unknown.canEdit, false);
  assert.equal(unknown.canViewDashboard, false);
});

test("reads allowed for shared collections, writes limited by role", () => {
  for (const path of ["users", "garages", "deliveryCategories", "drivers", "bikes"]) {
    assert.equal(checkDataAccess(user("observer"), path, "read").allowed, true, `observer read ${path}`);
    assert.equal(checkDataAccess(user("observer"), path, "write").allowed, false, `observer write ${path}`);
    assert.equal(checkDataAccess(user("admin"), path, "write").allowed, true, `admin write ${path}`);
  }
  assert.equal(checkDataAccess(user("observer"), "drivers/DRV-1", "write").allowed, false);
  assert.equal(checkDataAccess(user("garage"), "drivers/DRV-1", "write").allowed, false);
  assert.equal(checkDataAccess(user("garage"), "bikes/BK-1", "write").allowed, false);
  assert.equal(checkDataAccess(user("garage"), "users", "write").allowed, false);
});

test("attendance access follows permissions", () => {
  assert.equal(checkDataAccess(user("admin"), "attendance", "read").allowed, true);
  assert.equal(checkDataAccess(user("garage"), "attendance/ATT-1", "write").allowed, true);
  assert.equal(checkDataAccess(user("garage"), "attendance/ATT-1", "read").allowed, true);
  assert.equal(checkDataAccess(user("observer"), "attendance/ATT-1", "write").allowed, false);
  assert.equal(checkDataAccess(user("supervisor"), "attendance/ATT-1", "write").allowed, false);

  const noDashboard = user("observer", "USR-X", {
    canViewDashboard: false,
    canViewReports: false,
    canViewDrivers: false,
    canClockDriver: false,
  });
  assert.equal(checkDataAccess(noDashboard, "attendance", "read").allowed, false);
});

test("push tokens are scoped to the current user unless managing users", () => {
  assert.equal(checkDataAccess(user("observer", "USR-1"), "pushTokens/USR-1", "read").allowed, true);
  assert.equal(checkDataAccess(user("observer", "USR-1"), "pushTokens/USR-1/TOK", "write").allowed, true);
  assert.equal(checkDataAccess(user("observer", "USR-1"), "pushTokens", "read").allowed, false);
  assert.equal(checkDataAccess(user("observer", "USR-1"), "pushTokens/USR-2/TOK", "write").allowed, false);
  assert.equal(checkDataAccess(user("admin", "USR-9"), "pushTokens/USR-2/TOK", "write").allowed, true);
});

test("couriertrack node is server-only except iOS tracker admin UI", () => {
  assert.equal(checkDataAccess(user("admin"), "couriertrack/iosTrackers", "read").allowed, true);
  assert.equal(checkDataAccess(user("admin"), "couriertrack/iosTrackers", "write").allowed, true);
  assert.equal(checkDataAccess(user("observer"), "couriertrack/iosTrackers", "read").allowed, false);
  assert.equal(checkDataAccess(user("admin"), "couriertrack/webSessions", "read").allowed, false);
  assert.equal(checkDataAccess(user("admin"), "couriertrack/webAuthAttempts", "write").allowed, false);
  assert.equal(checkDataAccess(user("admin"), "unknownRoot", "read").allowed, false);
});

test("sanitizeDataForPath removes password hashes", () => {
  const users = {
    "USR-1": { name: "A", username: "a", password: "secret-hash", role: "admin" },
    "USR-2": { name: "B", username: "b", password: "other-hash", role: "observer" },
  };
  const sanitized = sanitizeDataForPath("users", users) as Record<string, Record<string, unknown>>;
  assert.equal("password" in sanitized["USR-1"], false);
  assert.equal("password" in sanitized["USR-2"], false);
  assert.equal(sanitized["USR-1"].name, "A");

  const single = sanitizeDataForPath("users/USR-1", users["USR-1"]) as Record<string, unknown>;
  assert.equal("password" in single, false);
  assert.equal(single.username, "a");

  assert.equal(sanitizeDataForPath("users/USR-1/password", "secret-hash"), null);
  assert.equal(sanitizeDataForPath("users/USR-1/username", "a"), "a");
  assert.deepEqual(sanitizeDataForPath("drivers", { a: 1 }), { a: 1 });
  assert.equal(sanitizeDataForPath("users", null), null);
});
