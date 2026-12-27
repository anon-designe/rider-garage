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
import type { User } from "@/types/user";
import { setLastActiveTime } from "@/lib/notification-last-active";
import {
  ROLE_PERMISSIONS,
  DEFAULT_PERMISSIONS,
  resolvePermissions,
  type Permissions,
} from "@/lib/permissions";

export type { Permissions };
export { ROLE_PERMISSIONS };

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
    return resolvePermissions(user.role, user.customPermissions);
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


