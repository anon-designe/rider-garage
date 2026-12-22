"use client";

import { useCallback, useEffect, useState } from "react";
import { Bell, BellOff, BellRing, Loader2, Volume2, VolumeX } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/contexts/auth-context";
import {
  areBrowserNotificationsEnabled,
  disableBrowserNotifications,
  enableBrowserNotifications,
  getBrowserNotificationPreference,
  isBrowserNotificationSupported,
} from "@/lib/browser-notifications";
import { isFcmConfigured } from "@/lib/fcm";
import {
  areNotificationSoundsEnabled,
  playAttendanceSound,
  setNotificationSoundsEnabled,
  unlockNotificationAudio,
} from "@/lib/notification-sounds";

/* Compact pill toggle — fixed min-width so it never shifts or overflows */
function PillToggle({
  checked,
  onChange,
  disabled,
  loading,
  labelOn,
  labelOff,
}: {
  checked: boolean;
  onChange: () => void;
  disabled?: boolean;
  loading?: boolean;
  labelOn: string;
  labelOff: string;
}) {
  return (
    <button
      type="button"
      onClick={onChange}
      disabled={disabled}
      aria-pressed={checked}
      className={cn(
        "inline-flex min-w-[92px] shrink-0 items-center justify-center gap-2 rounded-full px-4 py-2 text-sm font-semibold transition-all duration-200 focus-ring",
        checked
          ? "bg-brand-600 text-white ring-1 ring-brand-600 hover:bg-brand-700"
          : "bg-surface-100 text-surface-700 ring-1 ring-surface-200 hover:bg-surface-200",
        disabled && "cursor-not-allowed opacity-60"
      )}
    >
      {loading ? (
        <Loader2 className="h-4 w-4 animate-spin" />
      ) : (
        <span
          className={cn(
            "flex h-5 w-5 items-center justify-center rounded-full transition-colors",
            checked ? "bg-brand-500 text-white" : "bg-white text-slate-400 ring-1 ring-surface-300"
          )}
        >
          {checked ? <Bell className="h-3 w-3" /> : <BellOff className="h-3 w-3" />}
        </span>
      )}
      <span className="whitespace-nowrap">{checked ? labelOn : labelOff}</span>
    </button>
  );
}

export function BrowserNotificationsSection() {
  const { user } = useAuth();
  const [supported, setSupported] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [soundsEnabled, setSoundsEnabled] = useState(true);
  const [permission, setPermission] = useState<NotificationPermission>("default");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    setSupported(isBrowserNotificationSupported());
    setSoundsEnabled(areNotificationSoundsEnabled());
    if (!isBrowserNotificationSupported()) return;
    setPermission(Notification.permission);
    setEnabled(areBrowserNotificationsEnabled());
  }, []);

  const handleEnable = useCallback(async () => {
    setLoading(true);
    setMessage(null);
    const result = await enableBrowserNotifications(
      user ? { id: user.id, role: user.role, garageId: user.garageId } : undefined,
      { awaitPushRegistration: true }
    );
    setPermission(result.permission);
    setEnabled(result.ok);
    if (result.ok) {
      setMessage(
        result.pushRegistered
          ? "Push notifications enabled. You will receive alerts even when the browser is closed."
          : "Browser notifications are enabled. Add NEXT_PUBLIC_FIREBASE_VAPID_KEY and deploy Cloud Functions for push when the browser is closed."
      );
    } else if (result.permission === "denied") {
      setMessage("Permission denied. Enable notifications in your browser site settings, then try again.");
    } else {
      setMessage("Notification permission was not granted.");
    }
    setLoading(false);
  }, [user?.id]);

  const handleDisable = useCallback(async () => {
    await disableBrowserNotifications(user?.id);
    setEnabled(false);
    setMessage("Browser notifications are turned off.");
  }, [user?.id]);

  const handleSoundsToggle = useCallback(() => {
    const next = !soundsEnabled;
    setNotificationSoundsEnabled(next);
    setSoundsEnabled(next);
    if (next) {
      unlockNotificationAudio();
      playAttendanceSound("entry");
    }
  }, [soundsEnabled]);

  const previewExitSound = useCallback(() => {
    unlockNotificationAudio();
    playAttendanceSound("exit");
  }, []);

  const previewEntrySound = useCallback(() => {
    unlockNotificationAudio();
    playAttendanceSound("entry");
  }, []);

  return (
    <div className="space-y-4">
      {/* ── Notification sounds ─────────────────────────────────── */}
      <section className="glass-panel rounded-2xl p-5 ring-1 ring-white/60 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-violet-50 text-violet-600 ring-1 ring-violet-100">
              <Volume2 className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-surface-900">Notification Sounds</h3>
              <p className="mt-1 text-sm text-slate-500">
                Play a sound when a driver leaves or returns to the garage.
              </p>
            </div>
          </div>

          <PillToggle
            checked={soundsEnabled}
            onChange={handleSoundsToggle}
            labelOn="On"
            labelOff="Off"
          />
        </div>

        {soundsEnabled && (
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-surface-200 pt-4">
            <span className="text-xs text-slate-400">Preview:</span>
            <button
              type="button"
              onClick={previewExitSound}
              className="rounded-lg bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 ring-1 ring-rose-200 transition-colors hover:bg-rose-100"
            >
              Exit sound
            </button>
            <button
              type="button"
              onClick={previewEntrySound}
              className="rounded-lg bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200 transition-colors hover:bg-emerald-100"
            >
              Return sound
            </button>
          </div>
        )}
      </section>

      {/* ── Browser notifications ──────────────────────────────── */}
      <section className="glass-panel rounded-2xl p-5 ring-1 ring-white/60 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600 ring-1 ring-brand-100">
              {supported ? <BellRing className="h-5 w-5" /> : <BellOff className="h-5 w-5 text-slate-400" />}
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-surface-900">Browser Notifications</h3>
              <p className="mt-1 text-sm text-slate-500">
                {supported
                  ? "Get alerts when drivers leave or return — even when this tab is in the background."
                  : "Your browser does not support desktop notifications."}
              </p>
            </div>
          </div>

          {supported && (
            <PillToggle
              checked={enabled}
              onChange={enabled ? handleDisable : handleEnable}
              disabled={loading || (!enabled && permission === "denied")}
              loading={loading}
              labelOn="On"
              labelOff="Off"
            />
          )}
          {!supported && (
            <span className="inline-flex shrink-0 items-center rounded-full bg-surface-100 px-3 py-1 text-xs font-semibold text-slate-500 ring-1 ring-surface-200">
              Not supported
            </span>
          )}
        </div>

        {supported && (
          <div className="mt-4 space-y-2 border-t border-surface-200 pt-4">
            {!isFcmConfigured() && (
              <p className="text-xs leading-relaxed text-amber-700">
                Add <code className="font-mono">NEXT_PUBLIC_FIREBASE_VAPID_KEY</code> in{" "}
                <code className="font-mono">.env.local</code> and deploy Cloud Functions to unlock
                push when the browser is closed.
              </p>
            )}
            {permission === "denied" && (
              <p className="text-xs leading-relaxed text-amber-700">
                Notifications are blocked by your browser. Open site settings and allow
                notifications for this website.
              </p>
            )}
            {message && (
              <p className={cn("text-xs leading-relaxed", enabled ? "text-emerald-700" : "text-slate-600")}>
                {message}
              </p>
            )}
            {getBrowserNotificationPreference() === null && !enabled && permission === "default" && (
              <p className="text-xs leading-relaxed text-slate-400">
                Tip: managers and admins on other devices should enable this to catch driver
                movements while working in another tab.
              </p>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
