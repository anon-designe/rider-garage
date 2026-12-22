const STORAGE_KEY = "rider-garage-notification-sounds";
const PREFS_STORAGE_KEY = "rider-garage-notification-sound-prefs";
const BASE_VOLUME = 0.22;

export type AttendanceSoundKind = "exit" | "entry";

export type NotificationSoundCategory = "chime" | "bell" | "melody" | "alert" | "digital" | "soft";

export type NotificationSoundNote = {
  /** Frequency in Hz. */
  freq: number;
  /** Start offset in seconds from the beginning of the sound. */
  at: number;
  /** Duration in seconds. */
  duration: number;
  type?: OscillatorType;
  /** Relative gain (1 = full preset volume). */
  gain?: number;
  /** Optional target frequency to glide to over the note duration. */
  slideTo?: number;
};

export type NotificationSoundPreset = {
  id: string;
  name: string;
  description: string;
  category: NotificationSoundCategory;
  notes: NotificationSoundNote[];
};

export type NotificationSoundPrefs = {
  exitSoundId: string;
  entrySoundId: string;
  /** Master volume, 0..1. */
  volume: number;
};

export const NOTIFICATION_SOUNDS: NotificationSoundPreset[] = [
  {
    id: "classic-exit",
    name: "Departure",
    description: "Descending classic tone",
    category: "chime",
    notes: [
      { freq: 784, at: 0, duration: 0.14 },
      { freq: 622, at: 0.16, duration: 0.14 },
      { freq: 494, at: 0.32, duration: 0.18, gain: 0.9 },
    ],
  },
  {
    id: "classic-entry",
    name: "Return",
    description: "Ascending classic tone",
    category: "chime",
    notes: [
      { freq: 523, at: 0, duration: 0.12, gain: 0.9 },
      { freq: 659, at: 0.14, duration: 0.12 },
      { freq: 784, at: 0.28, duration: 0.16 },
      { freq: 988, at: 0.44, duration: 0.2, gain: 0.85 },
    ],
  },
  {
    id: "ding-dong",
    name: "Ding Dong",
    description: "Two-note doorbell down",
    category: "bell",
    notes: [
      { freq: 880, at: 0, duration: 0.28, type: "triangle" },
      { freq: 660, at: 0.22, duration: 0.42, type: "triangle" },
    ],
  },
  {
    id: "ding-dong-up",
    name: "Ding Dong Up",
    description: "Two-note doorbell up",
    category: "bell",
    notes: [
      { freq: 660, at: 0, duration: 0.22, type: "triangle" },
      { freq: 880, at: 0.2, duration: 0.42, type: "triangle" },
    ],
  },
  {
    id: "soft-chime",
    name: "Soft Chime",
    description: "Gentle layered chime",
    category: "soft",
    notes: [
      { freq: 523.25, at: 0, duration: 0.45, gain: 0.8 },
      { freq: 659.25, at: 0.08, duration: 0.45, gain: 0.7 },
      { freq: 783.99, at: 0.16, duration: 0.55, gain: 0.7 },
    ],
  },
  {
    id: "bright-bell",
    name: "Bright Bell",
    description: "Sparkling high bell",
    category: "bell",
    notes: [
      { freq: 1046.5, at: 0, duration: 0.6, gain: 0.8 },
      { freq: 2093, at: 0, duration: 0.35, gain: 0.25 },
      { freq: 1318.5, at: 0.12, duration: 0.5, type: "triangle", gain: 0.5 },
    ],
  },
  {
    id: "marimba",
    name: "Marimba",
    description: "Warm wooden melody",
    category: "melody",
    notes: [
      { freq: 440, at: 0, duration: 0.18, type: "triangle" },
      { freq: 554.37, at: 0.12, duration: 0.18, type: "triangle" },
      { freq: 659.25, at: 0.24, duration: 0.18, type: "triangle" },
      { freq: 523.25, at: 0.38, duration: 0.3, type: "triangle" },
    ],
  },
  {
    id: "rising-arpeggio",
    name: "Rising Arpeggio",
    description: "Fast upward arpeggio",
    category: "melody",
    notes: [
      { freq: 523.25, at: 0, duration: 0.16 },
      { freq: 659.25, at: 0.09, duration: 0.16 },
      { freq: 783.99, at: 0.18, duration: 0.16 },
      { freq: 1046.5, at: 0.27, duration: 0.22 },
      { freq: 1318.5, at: 0.38, duration: 0.3 },
    ],
  },
  {
    id: "falling-arpeggio",
    name: "Falling Arpeggio",
    description: "Fast downward arpeggio",
    category: "melody",
    notes: [
      { freq: 1318.5, at: 0, duration: 0.14 },
      { freq: 1046.5, at: 0.09, duration: 0.14 },
      { freq: 783.99, at: 0.18, duration: 0.16 },
      { freq: 659.25, at: 0.27, duration: 0.18 },
      { freq: 523.25, at: 0.38, duration: 0.3 },
    ],
  },
  {
    id: "digital-beep",
    name: "Digital Beep",
    description: "Short retro beeps",
    category: "digital",
    notes: [
      { freq: 1200, at: 0, duration: 0.07, type: "square", gain: 0.7 },
      { freq: 1200, at: 0.12, duration: 0.07, type: "square", gain: 0.7 },
      { freq: 1600, at: 0.24, duration: 0.14, type: "square", gain: 0.8 },
    ],
  },
  {
    id: "alert-pulse",
    name: "Alert Pulse",
    description: "Three steady pulses",
    category: "alert",
    notes: [
      { freq: 880, at: 0, duration: 0.12, type: "sawtooth", gain: 0.55 },
      { freq: 880, at: 0.18, duration: 0.12, type: "sawtooth", gain: 0.55 },
      { freq: 880, at: 0.36, duration: 0.12, type: "sawtooth", gain: 0.55 },
      { freq: 880, at: 0.54, duration: 0.2, type: "sawtooth", gain: 0.6 },
    ],
  },
  {
    id: "sonar",
    name: "Sonar Ping",
    description: "Echoing submarine ping",
    category: "chime",
    notes: [
      { freq: 880, at: 0, duration: 0.18, gain: 0.8 },
      { freq: 880, at: 0.3, duration: 0.2, gain: 0.45 },
      { freq: 880, at: 0.6, duration: 0.3, gain: 0.2 },
    ],
  },
  {
    id: "coin",
    name: "Coin",
    description: "Crisp arcade coin",
    category: "digital",
    notes: [
      { freq: 987.77, at: 0, duration: 0.08, type: "square", gain: 0.6 },
      { freq: 1318.5, at: 0.08, duration: 0.35, type: "square", gain: 0.7 },
    ],
  },
  {
    id: "siren",
    name: "Siren",
    description: "Wailing two-tone alert",
    category: "alert",
    notes: [
      { freq: 700, at: 0, duration: 0.16, type: "triangle", gain: 0.8 },
      { freq: 950, at: 0.18, duration: 0.16, type: "triangle", gain: 0.8 },
      { freq: 700, at: 0.36, duration: 0.16, type: "triangle", gain: 0.8 },
      { freq: 950, at: 0.54, duration: 0.22, type: "triangle", gain: 0.8 },
    ],
  },
  {
    id: "success-fanfare",
    name: "Success Fanfare",
    description: "Triumphant chord finish",
    category: "melody",
    notes: [
      { freq: 523.25, at: 0, duration: 0.18, type: "triangle", gain: 0.8 },
      { freq: 659.25, at: 0.12, duration: 0.18, type: "triangle", gain: 0.8 },
      { freq: 783.99, at: 0.24, duration: 0.18, type: "triangle", gain: 0.85 },
      { freq: 1046.5, at: 0.36, duration: 0.5, type: "triangle", gain: 0.7 },
      { freq: 783.99, at: 0.36, duration: 0.5, type: "triangle", gain: 0.45 },
      { freq: 659.25, at: 0.36, duration: 0.5, type: "triangle", gain: 0.45 },
    ],
  },
  {
    id: "bubble-pop",
    name: "Bubble Pop",
    description: "Quick upward blips",
    category: "soft",
    notes: [
      { freq: 320, at: 0, duration: 0.12, gain: 0.8, slideTo: 880 },
      { freq: 700, at: 0.14, duration: 0.14, gain: 0.5, slideTo: 1100 },
    ],
  },
  {
    id: "soft-notify",
    name: "Soft Notify",
    description: "Minimal two-note notice",
    category: "soft",
    notes: [
      { freq: 659.25, at: 0, duration: 0.2, gain: 0.7 },
      { freq: 880, at: 0.18, duration: 0.35, gain: 0.6 },
    ],
  },
  {
    id: "urgent-alarm",
    name: "Urgent Alarm",
    description: "Fast alternating alarm",
    category: "alert",
    notes: [
      { freq: 1000, at: 0, duration: 0.1, type: "square", gain: 0.5 },
      { freq: 750, at: 0.12, duration: 0.1, type: "square", gain: 0.5 },
      { freq: 1000, at: 0.24, duration: 0.1, type: "square", gain: 0.5 },
      { freq: 750, at: 0.36, duration: 0.1, type: "square", gain: 0.5 },
      { freq: 1000, at: 0.48, duration: 0.18, type: "square", gain: 0.6 },
    ],
  },
];

export const DEFAULT_NOTIFICATION_SOUND_PREFS: NotificationSoundPrefs = {
  exitSoundId: "classic-exit",
  entrySoundId: "classic-entry",
  volume: 1,
};

let audioContext: AudioContext | null = null;

function getPreset(id: string): NotificationSoundPreset {
  return NOTIFICATION_SOUNDS.find((preset) => preset.id === id) ?? NOTIFICATION_SOUNDS[0];
}

function clampVolume(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 1;
  return Math.min(1, Math.max(0, value));
}

export function areNotificationSoundsEnabled(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return value !== "disabled";
  } catch {
    return true;
  }
}

export function setNotificationSoundsEnabled(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, enabled ? "enabled" : "disabled");
  } catch {
    // Ignore storage errors (private mode, quota)
  }
}

export function getNotificationSoundPrefs(): NotificationSoundPrefs {
  if (typeof window === "undefined") return { ...DEFAULT_NOTIFICATION_SOUND_PREFS };
  try {
    const raw = localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_NOTIFICATION_SOUND_PREFS };
    const parsed = JSON.parse(raw) as Partial<NotificationSoundPrefs>;
    return {
      exitSoundId: NOTIFICATION_SOUNDS.some((p) => p.id === parsed.exitSoundId)
        ? (parsed.exitSoundId as string)
        : DEFAULT_NOTIFICATION_SOUND_PREFS.exitSoundId,
      entrySoundId: NOTIFICATION_SOUNDS.some((p) => p.id === parsed.entrySoundId)
        ? (parsed.entrySoundId as string)
        : DEFAULT_NOTIFICATION_SOUND_PREFS.entrySoundId,
      volume: clampVolume(parsed.volume),
    };
  } catch {
    return { ...DEFAULT_NOTIFICATION_SOUND_PREFS };
  }
}

export function setNotificationSoundPrefs(patch: Partial<NotificationSoundPrefs>): NotificationSoundPrefs {
  const current = getNotificationSoundPrefs();
  const next: NotificationSoundPrefs = {
    exitSoundId:
      patch.exitSoundId && NOTIFICATION_SOUNDS.some((p) => p.id === patch.exitSoundId)
        ? patch.exitSoundId
        : current.exitSoundId,
    entrySoundId:
      patch.entrySoundId && NOTIFICATION_SOUNDS.some((p) => p.id === patch.entrySoundId)
        ? patch.entrySoundId
        : current.entrySoundId,
    volume: patch.volume !== undefined ? clampVolume(patch.volume) : current.volume,
  };
  if (typeof window !== "undefined") {
    try {
      localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage errors
    }
  }
  return next;
}

export function unlockNotificationAudio(): void {
  if (typeof window === "undefined") return;
  if (!audioContext) {
    const Ctor =
      window.AudioContext ??
      (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    audioContext = new Ctor();
  }
  if (audioContext.state === "suspended") {
    void audioContext.resume();
  }
}

function playNote(
  ctx: AudioContext,
  note: NotificationSoundNote,
  baseTime: number,
  masterVolume: number
) {
  const start = baseTime + note.at;
  const volume = Math.max(0.0001, masterVolume * (note.gain ?? 1));
  const oscillator = ctx.createOscillator();
  const gain = ctx.createGain();

  oscillator.type = note.type ?? "sine";
  oscillator.frequency.setValueAtTime(note.freq, start);
  if (note.slideTo && Number.isFinite(note.slideTo)) {
    oscillator.frequency.exponentialRampToValueAtTime(Math.max(1, note.slideTo), start + note.duration);
  }

  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(volume, start + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + note.duration);

  oscillator.connect(gain);
  gain.connect(ctx.destination);

  oscillator.start(start);
  oscillator.stop(start + note.duration + 0.05);
}

function playPreset(presetId: string, force = false): void {
  if (!force && !areNotificationSoundsEnabled()) return;

  unlockNotificationAudio();
  if (!audioContext) return;
  if (!force && audioContext.state === "suspended") {
    void audioContext.resume();
  }

  const prefs = getNotificationSoundPrefs();
  const masterVolume = BASE_VOLUME * prefs.volume;
  if (masterVolume <= 0) return;

  const preset = getPreset(presetId);
  const start = audioContext.currentTime + 0.01;
  for (const note of preset.notes) {
    playNote(audioContext, note, start, masterVolume);
  }
}

/** Previews a sound by id regardless of the global on/off toggle (used in settings). */
export function previewNotificationSound(soundId: string): void {
  playPreset(soundId, true);
}

/** Plays the sound selected for a driver exit or return. */
export function playAttendanceSound(kind: AttendanceSoundKind): void {
  const prefs = getNotificationSoundPrefs();
  playPreset(kind === "exit" ? prefs.exitSoundId : prefs.entrySoundId);
}

/** Previews the currently selected sound for a driver exit or return. */
export function previewAttendanceSound(kind: AttendanceSoundKind): void {
  const prefs = getNotificationSoundPrefs();
  playPreset(kind === "exit" ? prefs.exitSoundId : prefs.entrySoundId, true);
}
