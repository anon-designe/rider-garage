"use client";

import { useEffect, useState } from "react";
import type { AttendanceSummary } from "@/types/attendance-summary";

type UseAttendanceSummaryResult = {
  summary: AttendanceSummary | null;
  loading: boolean;
  error: string | null;
};

/**
 * Fetches the server-side attendance aggregate instead of streaming the whole
 * attendance history to the browser. Re-fetches when `refreshKey` changes and
 * polls lightly so closed/edited sessions show up without a full history stream.
 */
export function useAttendanceSummary(
  refreshKey?: unknown,
  pollMs = 60_000,
): UseAttendanceSummaryResult {
  const [summary, setSummary] = useState<AttendanceSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const response = await fetch("/api/data/attendance-summary", {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
        });
        const data = (await response.json()) as {
          success?: boolean;
          summary?: AttendanceSummary;
          message?: string;
        };
        if (!response.ok || !data.success || !data.summary) {
          throw new Error(data.message || `Request failed (${response.status})`);
        }
        if (!cancelled) {
          setSummary(data.summary);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Could not load attendance summary");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void load();
    const timer = pollMs > 0 ? window.setInterval(load, pollMs) : null;
    return () => {
      cancelled = true;
      if (timer) window.clearInterval(timer);
    };
  }, [refreshKey, pollMs]);

  return { summary, loading, error };
}
