"use client";

import { useEffect, useCallback, useRef } from "react";
import { useAuth } from "@/contexts/auth-context";

const IDLE_TIMEOUT_MS = 15 * 60 * 1000; // 15 minutes

/**
 * Signs the user out automatically after a period of inactivity.
 *
 * Real access control is enforced server-side (HTTP-only session cookies,
 * server-side credential verification) — client-side checks are only UX.
 */
export function SecurityGuard({ children }: { children: React.ReactNode }) {
  const { logout, isAuthenticated } = useAuth();
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const resetIdleTimer = useCallback(() => {
    if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    if (!isAuthenticated) return;
    idleTimerRef.current = setTimeout(() => {
      logout();
    }, IDLE_TIMEOUT_MS);
  }, [isAuthenticated, logout]);

  // Auto logout on inactivity
  useEffect(() => {
    if (!isAuthenticated) return;
    resetIdleTimer();
    return () => {
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    };
  }, [isAuthenticated, resetIdleTimer]);

  useEffect(() => {
    if (!isAuthenticated) return;
    const events = ["mousedown", "keydown", "touchstart", "scroll"];
    const handler = () => resetIdleTimer();
    events.forEach((eventName) => window.addEventListener(eventName, handler, { passive: true }));
    return () => {
      events.forEach((eventName) => window.removeEventListener(eventName, handler));
    };
  }, [isAuthenticated, resetIdleTimer]);

  return <>{children}</>;
}
