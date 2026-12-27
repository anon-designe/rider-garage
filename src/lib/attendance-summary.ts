/**
 * Server-side attendance aggregation.
 *
 * The control-panel dashboard needs all-time totals and per-driver summaries,
 * while the settings page only needs the record count. Aggregating on the
 * server keeps the potentially huge attendance history out of the browser.
 */
import { readSessionUser, fail } from "@/lib/web-auth";
import { checkDataAccess } from "@/lib/data-acl";
import { dbGet } from "@/lib/server-db";
import type { AttendanceRecord } from "@/types/attendance";
import type { AttendanceSummary, DriverAttendanceSummary } from "@/types/attendance-summary";

const HOUR_MS = 3_600_000;
const SEVEN_DAYS_MS = 7 * 24 * HOUR_MS;
const RECENT_COMPLETED_LIMIT = 200;

function finiteNumber(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function timeMs(value: unknown): number {
  if (typeof value !== "string" || !value) return NaN;
  return new Date(value).getTime();
}

function hoursBetween(clockInMs: number, clockOutMs: number, nowMs: number): number {
  const start = Number.isFinite(clockInMs) ? clockInMs : nowMs;
  const end = Number.isFinite(clockOutMs) ? clockOutMs : nowMs;
  return Math.max(0, (end - start) / HOUR_MS);
}

function emptyDriverSummary(): DriverAttendanceSummary {
  return {
    records: 0,
    sessions: 0,
    totalOrders: 0,
    ratingSum: 0,
    avgRating: 0,
    totalHours: 0,
    active: false,
    completedLast7Days: 0,
  };
}

/**
 * Pure aggregation over the raw RTDB attendance map.
 * Mirrors the calculations previously done in the browser.
 */
export function summarizeAttendance(raw: unknown, nowMs = Date.now()): AttendanceSummary {
  const byDriver: Record<string, DriverAttendanceSummary> = {};
  const recentCompleted: AttendanceRecord[] = [];
  let totalRecords = 0;
  let totalOrders = 0;
  let totalHours = 0;
  let totalRatingSum = 0;

  const entries =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? Object.entries(raw as Record<string, unknown>)
      : [];

  for (const [id, value] of entries) {
    if (!value || typeof value !== "object" || Array.isArray(value)) continue;
    const record = value as Partial<AttendanceRecord>;
    const driverId = typeof record.driverId === "string" ? record.driverId : "";
    const clockInMs = timeMs(record.clockIn);
    const hasClockOut = typeof record.clockOut === "string" && record.clockOut.length > 0;
    const clockOutMs = hasClockOut ? timeMs(record.clockOut) : NaN;
    const orders = finiteNumber(record.ordersDelivered);
    const rating = finiteNumber(record.rating);
    const hours = hoursBetween(clockInMs, clockOutMs, nowMs);
    const isActive = Boolean(record.clockIn) && !hasClockOut;
    const within7Days =
      hasClockOut && Number.isFinite(clockInMs) && nowMs - clockInMs < SEVEN_DAYS_MS;

    const driver = byDriver[driverId] ?? (byDriver[driverId] = emptyDriverSummary());
    driver.records += 1;
    if (hasClockOut) driver.sessions += 1;
    driver.totalOrders += orders;
    driver.ratingSum += rating;
    driver.totalHours += hours;
    if (isActive) driver.active = true;
    if (within7Days) driver.completedLast7Days += 1;

    totalRecords += 1;
    totalOrders += orders;
    totalRatingSum += rating;
    totalHours += hours;

    if (within7Days && recentCompleted.length < RECENT_COMPLETED_LIMIT * 4) {
      recentCompleted.push({
        id,
        driverId,
        clockIn: typeof record.clockIn === "string" ? record.clockIn : "",
        clockOut: typeof record.clockOut === "string" ? record.clockOut : undefined,
        ordersDelivered: orders,
        rating,
        ...(typeof record.notes === "string" && record.notes ? { notes: record.notes } : {}),
      });
    }
  }

  for (const driver of Object.values(byDriver)) {
    driver.avgRating = driver.records > 0 ? driver.ratingSum / driver.records : 0;
  }

  recentCompleted.sort((a, b) => {
    const diff = timeMs(b.clockIn) - timeMs(a.clockIn);
    return Number.isFinite(diff) ? diff : 0;
  });

  return {
    totalRecords,
    totalOrders,
    totalHours,
    averageRating: totalRecords > 0 ? totalRatingSum / totalRecords : 0,
    byDriver,
    recentCompleted: recentCompleted.slice(0, RECENT_COMPLETED_LIMIT),
    generatedAtMs: nowMs,
  };
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

export async function handleAttendanceSummary(request: Request): Promise<Response> {
  try {
    const session = await readSessionUser(request);
    if (!session) return fail(401, "Not authenticated");

    const access = checkDataAccess(session.user, "attendance", "read");
    if (!access.allowed) return fail(access.status || 403, access.reason || "Access denied");

    const raw = await dbGet<unknown>("attendance");
    const summary = summarizeAttendance(raw, Date.now());
    return json({ success: true, summary });
  } catch (error) {
    console.error("attendance summary error:", error);
    return fail(500, "Could not load attendance summary");
  }
}
