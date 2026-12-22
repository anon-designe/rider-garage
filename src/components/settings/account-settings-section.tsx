"use client";

import { useState } from "react";
import { KeyRound, LogOut, ShieldCheck } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/contexts/auth-context";

const ROLE_LABELS: Record<string, string> = {
  admin: "Administrator",
  supervisor: "Supervisor",
  observer: "Observer",
  garage: "Garage Manager",
};

function PermissionRow({ label, granted }: { label: string; granted: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3 py-2.5">
      <span className="text-sm text-surface-800">{label}</span>
      <span
        className={cn(
          "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold",
          granted
            ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
            : "bg-surface-100 text-slate-400 ring-1 ring-surface-200"
        )}
      >
        <span className={cn("h-1.5 w-1.5 rounded-full", granted ? "bg-emerald-500" : "bg-slate-300")} />
        {granted ? "Granted" : "Not granted"}
      </span>
    </div>
  );
}

export function AccountSettingsSection() {
  const { user, permissions, logout } = useAuth();
  const [confirmLogout, setConfirmLogout] = useState(false);

  if (!user) return null;

  const initials = user.name
    .split(" ")
    .map((n) => n[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="space-y-6">
      {/* Profile card */}
      <div className="glass-panel rounded-2xl p-6 ring-1 ring-white/60">
        <div className="flex items-center gap-4">
          <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-400 to-brand-700 text-xl font-bold text-white shadow-lg shadow-brand-200/50">
            {initials}
          </div>
          <div className="min-w-0">
            <h3 className="truncate text-base font-bold text-surface-900">{user.name}</h3>
            <p className="mt-0.5 text-sm text-slate-500">{ROLE_LABELS[user.role] ?? user.role}</p>
            {user.email && <p className="truncate text-xs text-slate-400">{user.email}</p>}
          </div>
        </div>

        <div className="mt-6 space-y-2 border-t border-surface-200 pt-6">
          <div className="flex items-center justify-between text-sm">
            <span className="text-slate-500">Username</span>
            <span className="font-semibold text-surface-900">{user.username}</span>
          </div>
          <div className="flex items-center justify-between text-sm">
            <span className="text-slate-500">User ID</span>
            <span className="font-mono text-xs font-semibold text-surface-900">{user.id}</span>
          </div>
          <div className="flex items-center justify-between text-sm">
            <span className="text-slate-500">Phone</span>
            <span className="font-semibold text-surface-900">{user.phone || "—"}</span>
          </div>
        </div>

        {/* Sign out */}
        <div className="mt-7">
          {confirmLogout ? (
            <div className="rounded-xl bg-rose-50 p-3 ring-1 ring-rose-200">
              <p className="text-xs font-semibold text-rose-800">Sign out of this session?</p>
              <div className="mt-2.5 flex gap-2">
                <button
                  type="button"
                  onClick={logout}
                  className="flex-1 rounded-lg bg-rose-600 px-3 py-2 text-xs font-bold text-white transition-colors hover:bg-rose-700"
                >
                  Yes, sign out
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmLogout(false)}
                  className="flex-1 rounded-lg bg-white px-3 py-2 text-xs font-bold text-surface-800 ring-1 ring-surface-200 transition-colors hover:bg-surface-50"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmLogout(true)}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-surface-100 px-4 py-2.5 text-sm font-semibold text-surface-800 ring-1 ring-surface-200 transition-colors hover:bg-rose-50 hover:text-rose-700 hover:ring-rose-200"
            >
              <LogOut className="h-4 w-4" />
              Sign out
            </button>
          )}
        </div>
      </div>

      {/* Permissions card */}
      <div className="glass-panel rounded-2xl p-6 ring-1 ring-white/60">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600 ring-1 ring-brand-100">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-surface-900">Access & Permissions</h3>
            <p className="mt-1 text-sm text-slate-500">
              What your current role allows you to do across the system.
            </p>
          </div>
        </div>

        <div className="mt-5 space-y-1 rounded-xl bg-surface-50/60 px-4 py-2 ring-1 ring-surface-200/70">
          <PermissionRow label="Edit drivers & bikes" granted={permissions.canEdit} />
          <PermissionRow label="Manage users (Control Panel)" granted={permissions.canManageUsers} />
          <PermissionRow label="Clock drivers in / out" granted={permissions.canClockDriver} />
          <PermissionRow label="View reports" granted={permissions.canViewReports} />
          <PermissionRow label="View dashboard" granted={permissions.canViewDashboard} />
          <PermissionRow label="View garages" granted={permissions.canViewGarages} />
          <PermissionRow label="View bikes" granted={permissions.canViewBikes} />
          <PermissionRow label="View drivers" granted={permissions.canViewDrivers} />
        </div>

        <p className="mt-4 flex items-start gap-2 text-xs text-slate-400">
          <KeyRound className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          Permissions are assigned by role and can only be changed by an administrator from the Control Panel.
        </p>
      </div>
    </div>
  );
}
