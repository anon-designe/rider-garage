import type { AttendanceRecord } from "@/types/attendance";

export type DriverAttendanceSummary = {
  records: number;
  sessions: number;
  totalOrders: number;
  ratingSum: number;
  avgRating: number;
  totalHours: number;
  active: boolean;
  completedLast7Days: number;
};

export type AttendanceSummary = {
  totalRecords: number;
  totalOrders: number;
  totalHours: number;
  averageRating: number;
  byDriver: Record<string, DriverAttendanceSummary>;
  /** Most recent completed sessions from the last 7 days (capped). */
  recentCompleted: AttendanceRecord[];
  generatedAtMs: number;
};
