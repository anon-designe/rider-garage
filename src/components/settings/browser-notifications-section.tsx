"use client";

import { useCallback, useEffect, useState } from "react";
import { Bell, BellOff, BellRing, ChevronDown, Loader2, LogIn, LogOut, Play, Volume2 } from "lucide-react";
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
  DEFAULT_NOTIFICATION_SOUND_PREFS,
  getNotificationSoundPrefs,
  NOTIFICATION_SOUNDS,
  previewAttendanceSound,
  previewNotificationSound,
  setNotificationSoundPrefs,
  setNotificationSoundsEnabled,
  unlockNotificationAudio,
  type AttendanceSoundKind,
  type NotificationSoundCategory,
  type NotificationSoundPrefs,
} from "@/lib/notification-sounds";

const SOUND_CATEGORY_LABELS: Record<NotificationSoundCategory, string> = {
  chime: "Chime",
  bell: "Bell",
  melody: "Melody",
  alert: "Alert",
  digital: "Digital",
  soft: "Soft",
};

const SOUND_GROUPS = (Object.keys(SOUND_CATEGORY_LABELS) as NotificationSoundCategory[]).map(
  (category) => ({
    category,
    label: SOUND_CATEGORY_LABELS[category],
    sounds: NOTIFICATION_SOUNDS.filter((preset) => preset.category === category),
  })
);

function findSound(soundId: string) {
  return NOTIFICATION_SOUNDS.find((preset) => preset.id === soundId) ?? NOTIFICATION_SOUNDS[0];
}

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
  const [soundPrefs, setSoundPrefs] = useState<NotificationSoundPrefs>(DEFAULT_NOTIFICATION_SOUND_PREFS);
  const [permission, setPermission] = useState<NotificationPermission>("default");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    setSupported(isBrowserNotificationSupported());
    setSoundsEnabled(areNotificationSoundsEnabled());
    setSoundPrefs(getNotificationSoundPrefs());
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
      previewAttendanceSound("entry");
    }
  }, [soundsEnabled]);

  const previewExitSound = useCallback(() => {
    unlockNotificationAudio();
    previewAttendanceSound("exit");
  }, []);

  const previewEntrySound = useCallback(() => {
    unlockNotificationAudio();
    previewAttendanceSound("entry");
  }, []);

  const handleSelectSound = useCallback(
    (kind: AttendanceSoundKind, soundId: string) => {
      const patch = kind === "exit" ? { exitSoundId: soundId } : { entrySoundId: soundId };
      setSoundPrefs(setNotificationSoundPrefs(patch));
      unlockNotificationAudio();
      previewNotificationSound(soundId);
    },
    []
  );

  const handleVolumeChange = useCallback((volume: number) => {
    setSoundPrefs(setNotificationSoundPrefs({ volume }));
  }, []);

  const handleVolumeCommit = useCallback(() => {
    unlockNotificationAudio();
    previewNotificationSound(soundPrefs.exitSoundId);
  }, [soundPrefs.exitSoundId]);

  const exitPreset = findSound(soundPrefs.exitSoundId);
  const entryPreset = findSound(soundPrefs.entrySoundId);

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
                Pick a sound for drivers leaving or returning to the garage, adjust the volume, and preview each one.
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
          <div className="mt-5 space-y-5 border-t border-surface-200 pt-5">
            {/* Volume */}
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-600">
                <Volume2 className="h-4 w-4 text-violet-500" />
                Volume
                <span className="rounded-md bg-surface-100 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-slate-500">
                  {Math.round(soundPrefs.volume * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={Math.round(soundPrefs.volume * 100)}
                onChange={(event) => handleVolumeChange(Number(event.target.value) / 100)}
                onPointerUp={handleVolumeCommit}
                onKeyUp={handleVolumeCommit}
                aria-label="Notification sound volume"
                className="h-1.5 w-full cursor-pointer accent-violet-600 sm:w-56"
              />
            </div>

            {/* Sound picker */}
            <div>
              <div className="mb-2.5 flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-slate-600">Choose notification sounds</p>
                <span className="text-[10px] font-medium text-slate-400">
                  {NOTIFICATION_SOUNDS.length} sounds · plays on select
                </span>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                {/* Exit sound */}
                <div className="rounded-xl border border-surface-200 bg-white p-3 shadow-sm">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="exit-sound-select"
                      className="flex items-center gap-1.5 text-xs font-bold text-slate-600"
                    >
                      <span className="flex h-6 w-6 items-center justify-center rounded-md bg-rose-50 text-rose-600 ring-1 ring-rose-100">
                        <LogOut className="h-3 w-3" />
                      </span>
                      Exit sound
                    </label>
                    <span className="rounded bg-surface-100 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-slate-400">
                      {SOUND_CATEGORY_LABELS[exitPreset.category]}
                    </span>
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    <div className="relative min-w-0 flex-1">
                      <select
                        id="exit-sound-select"
                        value={soundPrefs.exitSoundId}
                        onChange={(event) => handleSelectSound("exit", event.target.value)}
                        title={exitPreset.description}
                        className="focus-ring w-full appearance-none rounded-lg border border-surface-200 bg-surface-50/70 py-2 pl-3 pr-8 text-xs font-semibold text-surface-900 outline-none transition-colors hover:border-rose-200 hover:bg-white focus:border-rose-300 focus:bg-white"
                      >
                        {SOUND_GROUPS.map((group) => (
                          <optgroup key={group.category} label={group.label}>
                            {group.sounds.map((preset) => (
                              <option key={preset.id} value={preset.id}>
                                {preset.name}
                              </option>
                            ))}
                          </optgroup>
                        ))}
                      </select>
                      <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    </div>
                    <button
                      type="button"
                      onClick={previewExitSound}
                      aria-label="Preview exit sound"
                      title={`Preview: ${exitPreset.name}`}
                      className="focus-ring flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-rose-50 text-rose-600 ring-1 ring-rose-200 transition-colors hover:bg-rose-100"
                    >
                      <Play className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <p className="mt-1.5 truncate text-[10px] text-slate-400">{exitPreset.description}</p>
                </div>

                {/* Return sound */}
                <div className="rounded-xl border border-surface-200 bg-white p-3 shadow-sm">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="entry-sound-select"
                      className="flex items-center gap-1.5 text-xs font-bold text-slate-600"
                    >
                      <span className="flex h-6 w-6 items-center justify-center rounded-md bg-emerald-50 text-emerald-600 ring-1 ring-emerald-100">
                        <LogIn className="h-3 w-3" />
                      </span>
                      Return sound
                    </label>
                    <span className="rounded bg-surface-100 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-slate-400">
                      {SOUND_CATEGORY_LABELS[entryPreset.category]}
                    </span>
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    <div className="relative min-w-0 flex-1">
                      <select
                        id="entry-sound-select"
                        value={soundPrefs.entrySoundId}
                        onChange={(event) => handleSelectSound("entry", event.target.value)}
                        title={entryPreset.description}
                        className="focus-ring w-full appearance-none rounded-lg border border-surface-200 bg-surface-50/70 py-2 pl-3 pr-8 text-xs font-semibold text-surface-900 outline-none transition-colors hover:border-emerald-200 hover:bg-white focus:border-emerald-300 focus:bg-white"
                      >
                        {SOUND_GROUPS.map((group) => (
                          <optgroup key={group.category} label={group.label}>
                            {group.sounds.map((preset) => (
                              <option key={preset.id} value={preset.id}>
                                {preset.name}
                              </option>
                            ))}
                          </optgroup>
                        ))}
                      </select>
                      <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    </div>
                    <button
                      type="button"
                      onClick={previewEntrySound}
                      aria-label="Preview return sound"
                      title={`Preview: ${entryPreset.name}`}
                      className="focus-ring flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 ring-1 ring-emerald-200 transition-colors hover:bg-emerald-100"
                    >
                      <Play className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <p className="mt-1.5 truncate text-[10px] text-slate-400">{entryPreset.description}</p>
                </div>
              </div>
            </div>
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
