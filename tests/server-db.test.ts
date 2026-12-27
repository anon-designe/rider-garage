import test from "node:test";
import assert from "node:assert/strict";
import {
  applyDataQuery,
  applyFirebaseStreamEvent,
  isValidDbPath,
  normalizeDbPath,
  parseDataQuery,
} from "../src/lib/server-db";

const sample = {
  A: { id: "A", clockIn: 100, driverId: "D1" },
  B: { id: "B", clockIn: 300, driverId: "D2" },
  C: { id: "C", clockIn: 200, driverId: "D1" },
  D: { id: "D", clockIn: 400, driverId: "D2" },
};

test("path normalization and validation", () => {
  assert.equal(normalizeDbPath(" /drivers/DRV-1/ "), "drivers/DRV-1");
  assert.equal(isValidDbPath("drivers/DRV-1"), true);
  assert.equal(isValidDbPath("attendance/ATT-2026_01.1"), true);
  assert.equal(isValidDbPath("../users"), false);
  assert.equal(isValidDbPath("users/.."), false);
  assert.equal(isValidDbPath("users\\bad"), false);
  assert.equal(isValidDbPath("users//x"), false);
  assert.equal(isValidDbPath("users?auth=x"), false);
});

test("applyDataQuery returns value untouched without query", () => {
  assert.equal(applyDataQuery(sample, {}), sample);
  assert.equal(applyDataQuery(null, { orderBy: "clockIn" }), null);
});

test("equalTo and range filters on child values", () => {
  const byDriver = applyDataQuery(sample, { orderBy: "driverId", equalTo: "D1" });
  assert.deepEqual(Object.keys(byDriver as object).sort(), ["A", "C"]);

  const range = applyDataQuery(sample, { orderBy: "clockIn", startAt: 200, endAt: 300 });
  assert.deepEqual(Object.keys(range as object).sort(), ["B", "C"]);

  const after = applyDataQuery(sample, { orderBy: "clockIn", startAt: 300 });
  assert.deepEqual(Object.keys(after as object).sort(), ["B", "D"]);
});

test("limitToLast keeps latest entries ordered by clockIn without mutating input", () => {
  const before = JSON.stringify(sample);
  const result = applyDataQuery(sample, { orderBy: "clockIn", limitToLast: 2 }) as Record<string, unknown>;
  assert.deepEqual(Object.keys(result).sort(), ["B", "D"]);
  assert.equal(JSON.stringify(sample), before);

  const zero = applyDataQuery(sample, { orderBy: "clockIn", limitToLast: 0 }) as Record<string, unknown>;
  assert.deepEqual(Object.keys(zero), []);
});

test("parseDataQuery parses typed query params", () => {
  const params = new URLSearchParams({
    orderBy: "clockIn",
    equalTo: '"D1"',
    startAt: "100",
    endAt: "300",
    limitToLast: "50",
  });
  const query = parseDataQuery(params);
  assert.equal(query.orderBy, "clockIn");
  assert.equal(query.equalTo, "D1");
  assert.equal(query.startAt, 100);
  assert.equal(query.endAt, 300);
  assert.equal(query.limitToLast, 50);

  const raw = parseDataQuery(new URLSearchParams({ equalTo: "abc", limitToLast: "-2" }));
  assert.equal(raw.equalTo, "abc");
  assert.equal(raw.limitToLast, undefined);
});

test("applyFirebaseStreamEvent applies put, patch and delete events", () => {
  const initial = applyFirebaseStreamEvent(null, {
    event: "put",
    data: { path: "/", data: { A: { clockIn: 1 }, B: { clockIn: 2 } } },
  });
  assert.deepEqual(initial, { A: { clockIn: 1 }, B: { clockIn: 2 } });

  const patched = applyFirebaseStreamEvent(initial, {
    event: "patch",
    data: { path: "/", data: { A: { clockIn: 5 } } },
  });
  assert.deepEqual(patched, { A: { clockIn: 5 }, B: { clockIn: 2 } });

  const nested = applyFirebaseStreamEvent(patched, {
    event: "patch",
    data: { path: "/A", data: { driverId: "D1" } },
  });
  assert.deepEqual(nested, { A: { clockIn: 5, driverId: "D1" }, B: { clockIn: 2 } });

  const putChild = applyFirebaseStreamEvent(nested, {
    event: "put",
    data: { path: "/C", data: { clockIn: 9 } },
  });
  assert.deepEqual(putChild, {
    A: { clockIn: 5, driverId: "D1" },
    B: { clockIn: 2 },
    C: { clockIn: 9 },
  });

  const deleted = applyFirebaseStreamEvent(putChild, {
    event: "put",
    data: { path: "/B", data: null },
  });
  assert.equal("B" in (deleted as Record<string, unknown>), false);

  const filtered = applyDataQuery(deleted, { orderBy: "clockIn", limitToLast: 1 });
  assert.deepEqual(filtered, { C: { clockIn: 9 } });
});
