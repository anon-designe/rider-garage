import type { Driver } from "@/types/driver";

/** Athens city centre (Syntagma / Acropolis area), Attica, Greece. */
export const ATHENS_CENTER = { lat: 37.9838, lng: 23.7275 } as const;
export const ATHENS_ZOOM = 12;
export const ATHENS_MIN_ZOOM = 9;
export const ATHENS_MAX_ZOOM = 18;

/** A driver's signal is considered stale after 10 minutes without an update. */
export const GPS_STALE_AFTER_MS = 10 * 60 * 1000;

export type ResolvedDriverLocation = {
  lat: number;
  lng: number;
  accuracy?: number;
  heading?: number;
  speed?: number;
  updatedAt?: number | string;
};

export type GpsFreshness = {
  label: string;
  stale: boolean;
  ageMs: number | null;
};

function toFiniteNumber(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function readLatLng(source: unknown): {
  lat: number;
  lng: number;
  record: Record<string, unknown>;
  outer: Record<string, unknown>;
} | null {
  if (!source || typeof source !== "object") return null;

  const raw = source as Record<string, unknown>;
  // Support GeolocationPosition-shaped payloads: { coords: { latitude, longitude }, timestamp }
  const record =
    raw.coords && typeof raw.coords === "object"
      ? (raw.coords as Record<string, unknown>)
      : raw;

  const lat = toFiniteNumber(record.lat ?? record.latitude);
  const lng = toFiniteNumber(record.lng ?? record.lon ?? record.longitude);

  if (lat === null || lng === null) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  // 0, 0 is the usual "no GPS fix yet" placeholder written by mobile apps.
  if (lat === 0 && lng === 0) return null;

  return { lat, lng, record, outer: raw };
}

/**
 * Converts the various timestamp formats a driver app may push into epoch ms.
 * Values below 1e12 are treated as Unix seconds, larger values as milliseconds.
 */
export function normalizeTimestamp(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value < 1e12 ? value * 1000 : value;
  }
  if (typeof value === "string" && value.trim() !== "") {
    const trimmed = value.trim();
    if (/^\d+$/.test(trimmed)) {
      const numeric = Number(trimmed);
      return numeric < 1e12 ? numeric * 1000 : numeric;
    }
    const parsed = Date.parse(trimmed);
    return Number.isNaN(parsed) ? undefined : parsed;
  }
  return undefined;
}

export function resolveDriverLocation(driver: Driver): ResolvedDriverLocation | null {
  const raw = driver as unknown as Record<string, unknown>;
  const candidates = [driver.location, raw.gps, raw.lastLocation, raw.last_location, raw];

  for (const candidate of candidates) {
    const parsed = readLatLng(candidate);
    if (!parsed) continue;

    const accuracy = toFiniteNumber(parsed.record.accuracy ?? parsed.outer.accuracy);
    const heading = toFiniteNumber(parsed.record.heading ?? parsed.outer.heading);
    const speed = toFiniteNumber(parsed.record.speed ?? parsed.outer.speed);
    const updatedAt = normalizeTimestamp(
      parsed.record.updatedAt ??
        parsed.outer.updatedAt ??
        parsed.record.updated_at ??
        parsed.outer.updated_at ??
        parsed.record.lastUpdate ??
        parsed.outer.lastUpdate ??
        parsed.record.last_update ??
        parsed.outer.last_update ??
        parsed.record.timestamp ??
        parsed.outer.timestamp,
    );

    return {
      lat: parsed.lat,
      lng: parsed.lng,
      ...(accuracy !== null ? { accuracy } : {}),
      ...(heading !== null ? { heading } : {}),
      ...(speed !== null ? { speed } : {}),
      ...(updatedAt !== undefined ? { updatedAt } : {}),
    };
  }

  return null;
}

export function getGpsFreshness(updatedAt?: number | string, now = Date.now()): GpsFreshness {
  const timestamp = normalizeTimestamp(updatedAt);
  if (timestamp === undefined) {
    return { label: "Time unknown", stale: false, ageMs: null };
  }

  const ageMs = Math.max(0, now - timestamp);
  if (ageMs < 60_000) return { label: "Live now", stale: false, ageMs };

  const minutes = Math.floor(ageMs / 60_000);
  if (minutes < 60) {
    return { label: `${minutes}m ago`, stale: ageMs > GPS_STALE_AFTER_MS, ageMs };
  }

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return { label: `${hours}h ago`, stale: true, ageMs };

  const days = Math.floor(hours / 24);
  return { label: `${days}d ago`, stale: true, ageMs };
}
