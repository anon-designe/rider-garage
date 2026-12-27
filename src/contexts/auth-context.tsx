"use client";

import {
  createContext,
  useContext,
  useState,
  useCallback,
  useMemo,
  useEffect,
  type ReactNode,
} from "react";
import type { User, RoleId } from "@/types/user";
import type { CustomPermissions } from "@/types/user";
import { setLastActiveTime } from "@/lib/notification-last-active";

/* ── Permission matrix ─────────────────────────────────────────────────
  canEdit:        add / edit / delete records in Bikes & Drivers
  canManageUsers: access Control Panel (users/garages management)
  canViewAll:     access all pages
  canClockDriver: clock drivers in/out from Dashboard
──────────────────────────────────────────────────────────────────────── */
export type Permissions = {
  canEdit: boolean;
  canManageUsers: boolean;
  canClockDriver: boolean;
  canViewReports: boolean;
  canViewDashboard: boolean;
  canViewGarages: boolean;
  canViewBikes: boolean;
  canViewDrivers: boolean;
  canViewSettings: boolean;
};

const ROLE_PERMISSIONS: Record<RoleId, Permissions> = {
  admin: {
    canEdit: true,
    canManageUsers: true,
    canClockDriver: true,
    canViewReports: true,
    canViewDashboard: true,
    canViewGarages: true,
    canViewBikes: true,
    canViewDrivers: true,
    canViewSettings: true,
  },
  supervisor: {
    canEdit: false,
    canManageUsers: false,
    canClockDriver: false,
    canViewReports: true,
    canViewDashboard: true,
    canViewGarages: true,
    canViewBikes: true,
    canViewDrivers: true,
    canViewSettings: false,
  },
  observer: {
    canEdit: false,
    canManageUsers: false,
    canClockDriver: false,
    canViewReports: false,
    canViewDashboard: true,
    canViewGarages: false,
    canViewBikes: true,
    canViewDrivers: true,
    canViewSettings: false,
  },
  garage: {
    canEdit: false,
    canManageUsers: false,
    canClockDriver: true,
    canViewReports: false,
    canViewDashboard: true,
    canViewGarages: false,
    canViewBikes: false,
    canViewDrivers: false,
    canViewSettings: false,
  },
};

/* ── Context value ─────────────────────────────────────────────────── */
export type AuthContextValue = {
  user: User | null;
  permissions: Permissions;
  /** Returns null on success, error string on failure */
  login: (username: string, password: string, rememberMe?: boolean) => Promise<string | null>;
  logout: () => void;
  isAuthenticated: boolean;
  isLoading: boolean;
};

const DEFAULT_PERMISSIONS: Permissions = {
  canEdit: false,
  canManageUsers: false,
  canClockDriver: false,
  canViewReports: false,
  canViewDashboard: false,
  canViewGarages: false,
  canViewBikes: false,
  canViewDrivers: false,
  canViewSettings: false,
};

const AuthContext = createContext<AuthContextValue | null>(null);

/* ── Provider ──────────────────────────────────────────────────────── */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  // Restore the HttpOnly session cookie from the server on mount.
  useEffect(() => {
    let active = true;
    // Clear any legacy localStorage/sessionStorage sessions from older builds.
    try {
      localStorage.removeItem("rider-garage-user");
      sessionStorage.removeItem("rider-garage-user");
    } catch {
      // Storage may be unavailable.
    }

    (async () => {
      try {
        const response = await fetch("/api/web-auth/session", {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
        });
        if (!response.ok) {
          if (active) setUser(null);
          return;
        }
        const data = (await response.json()) as { success?: boolean; user?: User };
        if (active) setUser(data.success && data.user ? data.user : null);
      } catch {
        if (active) setUser(null);
      } finally {
        if (active) setIsLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, []);

  const permissions = useMemo<Permissions>(() => {
    if (!user) return DEFAULT_PERMISSIONS;
    const base = ROLE_PERMISSIONS[user.role];
    if (!user.customPermissions) return base;
    const cp = user.customPermissions as CustomPermissions;
    return {
      canEdit:          cp.canEdit          ?? base.canEdit,
      canManageUsers:   cp.canManageUsers   ?? base.canManageUsers,
      canClockDriver:   cp.canClockDriver   ?? base.canClockDriver,
      canViewReports:   cp.canViewReports   ?? base.canViewReports,
      canViewDashboard: cp.canViewDashboard ?? base.canViewDashboard,
      canViewGarages:   cp.canViewGarages   ?? base.canViewGarages,
      canViewBikes:     cp.canViewBikes     ?? base.canViewBikes,
      canViewDrivers:   cp.canViewDrivers   ?? base.canViewDrivers,
      canViewSettings:  cp.canViewSettings  ?? base.canViewSettings,
    };
  }, [user]);

  const login = useCallback(
    async (username: string, password: string, rememberMe = false): Promise<string | null> => {
      try {
        const response = await fetch("/api/web-auth/login", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ username: username.trim(), password, rememberMe }),
        });
        let data: { success?: boolean; message?: string; user?: User } = {};
        try {
          data = (await response.json()) as typeof data;
        } catch {
          // Non-JSON response (e.g. proxy error).
        }
        if (!response.ok || !data.success || !data.user) {
          return data.message || "Sign in failed. Please try again.";
        }
        setUser(data.user);
        return null;
      } catch {
        return "Cannot reach the server. Check your connection and try again.";
      }
    },
    [],
  );

  const logout = useCallback(() => {
    setUser((current) => {
      if (current?.id) {
        setLastActiveTime(current.id);
      }
      return null;
    });
    void fetch("/api/web-auth/logout", {
      method: "POST",
      credentials: "same-origin",
      keepalive: true,
    }).catch(() => undefined);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({ user, permissions, login, logout, isAuthenticated: !!user, isLoading }),
    [user, permissions, login, logout, isLoading]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

/* ── Hook ──────────────────────────────────────────────────────────── */
export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}

/* ── Exported helpers ──────────────────────────────────────────────── */
export { ROLE_PERMISSIONS };
