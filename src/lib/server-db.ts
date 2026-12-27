/**
 * Server-side access to Firebase Realtime Database (REST).
 *
 * All browser data access goes through the authenticated `/api/data/*` routes
 * so Firebase credentials / open database rules are never exposed to clients.
 */

const DEFAULT_FIREBASE_DB_URL = "https://rider-garage-default-rtdb.firebaseio.com";
export const FIREBASE_DB_URL = (
  process.env.COURIERTRACK_FIREBASE_DB_URL ||
  process.env.FIREBASE_DB_URL ||
  DEFAULT_FIREBASE_DB_URL
)
  .trim()
  .replace(/\/+$/, "");
export const FIREBASE_DB_SECRET = (process.env.FIREBASE_DB_SECRET || "").trim();

export function normalizeDbPath(path: string): string {
  return String(path || "")
    .trim()
    .replace(/^\/+/, "")
    .replace(/\/+$/, "");
}

/** Validate that a database path contains no unsafe traversal segments. */
export function isValidDbPath(path: string): boolean {
  if (!path) return true;
  if (path.includes("..") || path.includes("\\") || path.includes("//")) return false;
  if (path.length > 512) return false;
  return /^[A-Za-z0-9_\-./]+$/.test(path);
}

export function firebaseRestUrl(path: string, params?: URLSearchParams): string {
  const clean = normalizeDbPath(path);
  const encoded = clean
    .split("/")
    .filter(Boolean)
    .map(encodeURIComponent)
    .join("/");
  const url = new URL(`${FIREBASE_DB_URL}/${encoded}.json`);
  if (params) {
    for (const [key, value] of params.entries()) url.searchParams.set(key, value);
  }
  if (FIREBASE_DB_SECRET) url.searchParams.set("auth", FIREBASE_DB_SECRET);
  return url.toString();
}

async function request(path: string, method: string, body?: unknown): Promise<Response> {
  return fetch(firebaseRestUrl(path), {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
    signal: AbortSignal.timeout(12_000),
  });
}

export async function dbGet<T>(path: string): Promise<T | null> {
  const response = await request(path, "GET");
  if (response.status === 204) return null;
  if (!response.ok) throw new Error(`Database read failed (${response.status})`);
  const text = await response.text();
  if (!text.trim()) return null;
  return JSON.parse(text) as T;
}

export async function dbPut(path: string, value: unknown): Promise<void> {
  const response = await request(path, "PUT", value);
  if (!response.ok) throw new Error(`Database write failed (${response.status})`);
}

export async function dbPatch(path: string, value: unknown): Promise<void> {
  const response = await request(path, "PATCH", value);
  if (!response.ok) throw new Error(`Database update failed (${response.status})`);
}

export async function dbDelete(path: string): Promise<void> {
  const response = await request(path, "DELETE");
  if (!response.ok && response.status !== 404) {
    throw new Error(`Database delete failed (${response.status})`);
  }
}

// ---------------------------------------------------------------------------
// Query filtering (applied server-side before data is sent to the browser)
// ---------------------------------------------------------------------------

export type DataQuery = {
  orderBy?: string;
  equalTo?: unknown;
  startAt?: unknown;
  endAt?: unknown;
  limitToLast?: number;
};

function childValue(entry: unknown, childPath: string): unknown {
  if (!entry || typeof entry !== "object") return null;
  let current: unknown = entry;
  for (const part of childPath.split("/")) {
    if (!current || typeof current !== "object") return null;
    current = (current as Record<string, unknown>)[part];
  }
  return current === undefined ? null : current;
}

function compareValues(a: unknown, b: unknown): number {
  if (a === null && b === null) return 0;
  if (a === null) return -1;
  if (b === null) return 1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  if (typeof a === "boolean" && typeof b === "boolean") return Number(a) - Number(b);
  return String(a).localeCompare(String(b));
}

export function applyDataQuery<T>(value: T, query: DataQuery): T | null {
  if (value === null || value === undefined) return null;
  if (!query.orderBy && query.equalTo === undefined && query.startAt === undefined && query.endAt === undefined && query.limitToLast === undefined) {
    return value;
  }

  if (typeof value !== "object" || Array.isArray(value)) return value;

  let entries = Object.entries(value as Record<string, unknown>);

  if (query.orderBy) {
    const child = query.orderBy;
    entries = entries.filter(([, entry]) => {
      const val = childValue(entry, child);
      if (query.equalTo !== undefined) {
        if (query.equalTo === null) return val === null;
        return val === query.equalTo;
      }
      if (query.startAt !== undefined && compareValues(val, query.startAt) < 0) return false;
      if (query.endAt !== undefined && compareValues(val, query.endAt) > 0) return false;
      return true;
    });
  } else if (query.equalTo !== undefined) {
    entries = entries.filter(([, entry]) => entry === query.equalTo);
  }

  if (query.orderBy && query.limitToLast !== undefined && query.limitToLast >= 0) {
    const child = query.orderBy;
    entries.sort(([, a], [, b]) => compareValues(childValue(a, child), childValue(b, child)));
    entries = entries.slice(Math.max(0, entries.length - query.limitToLast));
  }

  return Object.fromEntries(entries) as T;
}

export function parseDataQuery(searchParams: URLSearchParams): DataQuery {
  const query: DataQuery = {};
  const orderBy = searchParams.get("orderBy");
  if (orderBy) query.orderBy = orderBy;
  for (const key of ["equalTo", "startAt", "endAt"] as const) {
    const raw = searchParams.get(key);
    if (raw !== null) {
      try {
        query[key] = JSON.parse(raw);
      } catch {
        query[key] = raw;
      }
    }
  }
  const limitRaw = searchParams.get("limitToLast");
  if (limitRaw !== null) {
    const n = Number(limitRaw);
    if (Number.isFinite(n) && n >= 0) query.limitToLast = Math.floor(n);
  }
  return query;
}

// ---------------------------------------------------------------------------
// Firebase REST SSE stream reader
// ---------------------------------------------------------------------------

export type FirebaseStreamMessage = {
  event: string;
  data: unknown;
};

export async function* readFirebaseStream(
  path: string,
  signal: AbortSignal,
): AsyncGenerator<FirebaseStreamMessage> {
  const params = new URLSearchParams({ stream: "true" });
  const response = await fetch(firebaseRestUrl(path, params), {
    headers: { Accept: "text/event-stream" },
    cache: "no-store",
    signal,
  });
  if (!response.ok || !response.body) {
    throw new Error(`Database stream failed (${response.status})`);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let eventName = "message";
  let dataLines: string[] = [];

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let idx: number;
      while ((idx = buffer.indexOf("\n")) >= 0) {
        const rawLine = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 1);
        const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;

        if (line === "") {
          if (dataLines.length > 0) {
            const rawData = dataLines.join("\n");
            dataLines = [];
            let parsed: unknown = rawData;
            try {
              parsed = JSON.parse(rawData);
            } catch {
              // Keep raw string.
            }
            yield { event: eventName, data: parsed };
          }
          eventName = "message";
          continue;
        }
        if (line.startsWith(":")) continue;
        if (line.startsWith("event:")) {
          eventName = line.slice(6).trim();
        } else if (line.startsWith("data:")) {
          dataLines.push(line.slice(5).trimStart());
        }
      }
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // Ignore.
    }
  }
}

type StreamPayload = { path?: string; data?: unknown };

function setAtPath(root: unknown, segments: string[], value: unknown): unknown {
  if (segments.length === 0) return value;
  const [head, ...rest] = segments;
  const base: Record<string, unknown> =
    root && typeof root === "object" && !Array.isArray(root)
      ? { ...(root as Record<string, unknown>) }
      : {};
  if (rest.length === 0) {
    if (value === null || value === undefined) delete base[head];
    else base[head] = value;
  } else {
    base[head] = setAtPath(base[head], rest, value);
  }
  return base;
}

/** Apply a Firebase REST stream event to the current snapshot value. */
export function applyFirebaseStreamEvent(
  current: unknown,
  message: FirebaseStreamMessage,
): unknown {
  const payload = (message.data ?? {}) as StreamPayload;
  const eventPath = typeof payload.path === "string" ? payload.path : "/";
  if (eventPath === "/" || eventPath === "") {
    if (message.event === "patch" && current && typeof current === "object" && payload.data && typeof payload.data === "object") {
      return { ...(current as Record<string, unknown>), ...(payload.data as Record<string, unknown>) };
    }
    return payload.data ?? null;
  }
  const segments = eventPath.split("/").filter(Boolean);
  if (message.event === "patch" && payload.data && typeof payload.data === "object") {
    let next = current;
    for (const [key, value] of Object.entries(payload.data as Record<string, unknown>)) {
      next = setAtPath(next, [...segments, key], value);
    }
    return next;
  }
  return setAtPath(current, segments, payload.data ?? null);
}
