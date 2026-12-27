/**
 * Browser-side Realtime Database facade.
 *
 * It mirrors the small subset of the Firebase Database API used by the app
 * (ref / query / onValue / get / set / update / remove) but every operation is
 * executed through the authenticated `/api/data/*` server routes, where role
 * permissions are enforced. No Firebase credentials or direct database access
 * are used in the browser.
 */

export const db = { __riderGarageRtdbProxy: true } as const;
export type RtdbDatabase = typeof db;

export type DataQueryState = {
  orderBy?: string;
  equalTo?: unknown;
  startAt?: unknown;
  endAt?: unknown;
  limitToLast?: number;
};

export type RtdbRef = {
  readonly __rtdbRef: true;
  readonly path: string;
  readonly query: DataQueryState;
};

export type RtdbSnapshot<T = unknown> = {
  val: () => T | null;
  exists: () => boolean;
};

type Constraint =
  | { type: "orderByChild"; path: string }
  | { type: "equalTo"; value: unknown }
  | { type: "startAt"; value: unknown }
  | { type: "endAt"; value: unknown }
  | { type: "limitToLast"; count: number };

export function ref(_db: RtdbDatabase, path: string): RtdbRef {
  return {
    __rtdbRef: true,
    path: String(path || "").replace(/^\/+|\/+$/g, ""),
    query: {},
  };
}

export function orderByChild(path: string): Constraint {
  return { type: "orderByChild", path };
}

export function equalTo(value: unknown): Constraint {
  return { type: "equalTo", value };
}

export function startAt(value: unknown): Constraint {
  return { type: "startAt", value };
}

export function endAt(value: unknown): Constraint {
  return { type: "endAt", value };
}

export function limitToLast(count: number): Constraint {
  return { type: "limitToLast", count };
}

export function query(base: RtdbRef, ...constraints: Constraint[]): RtdbRef {
  const next: DataQueryState = { ...base.query };
  for (const constraint of constraints) {
    switch (constraint.type) {
      case "orderByChild":
        next.orderBy = constraint.path;
        break;
      case "equalTo":
        next.equalTo = constraint.value;
        break;
      case "startAt":
        next.startAt = constraint.value;
        break;
      case "endAt":
        next.endAt = constraint.value;
        break;
      case "limitToLast":
        next.limitToLast = constraint.count;
        break;
    }
  }
  return { __rtdbRef: true, path: base.path, query: next };
}

function buildParams(target: RtdbRef): URLSearchParams {
  const params = new URLSearchParams();
  params.set("path", target.path);
  if (target.query.orderBy !== undefined) params.set("orderBy", target.query.orderBy);
  if (target.query.equalTo !== undefined) params.set("equalTo", JSON.stringify(target.query.equalTo));
  if (target.query.startAt !== undefined) params.set("startAt", JSON.stringify(target.query.startAt));
  if (target.query.endAt !== undefined) params.set("endAt", JSON.stringify(target.query.endAt));
  if (target.query.limitToLast !== undefined) {
    params.set("limitToLast", String(target.query.limitToLast));
  }
  return params;
}

function makeSnapshot<T>(value: T | null): RtdbSnapshot<T> {
  return {
    val: () => value,
    exists: () => value !== null && value !== undefined,
  };
}

async function readErrorMessage(response: Response): Promise<string> {
  try {
    const data = (await response.json()) as { message?: string };
    return data.message || `Request failed (${response.status})`;
  } catch {
    return `Request failed (${response.status})`;
  }
}

export async function get<T = unknown>(target: RtdbRef): Promise<RtdbSnapshot<T>> {
  const params = buildParams(target);
  const response = await fetch(`/api/data/read?${params.toString()}`, {
    method: "GET",
    credentials: "same-origin",
    cache: "no-store",
  });
  if (!response.ok) throw new Error(await readErrorMessage(response));
  const data = (await response.json()) as { success?: boolean; value?: T | null };
  if (!data.success) throw new Error("Could not load data");
  return makeSnapshot<T>((data.value ?? null) as T | null);
}

export function onValue<T = unknown>(
  target: RtdbRef,
  callback: (snapshot: RtdbSnapshot<T>) => void,
  onError?: (error: Error) => void,
): () => void {
  const controller = new AbortController();
  const params = buildParams(target);
  const url = `/api/data/stream?${params.toString()}`;

  void (async () => {
    while (!controller.signal.aborted) {
      try {
        const response = await fetch(url, {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
          signal: controller.signal,
          headers: { Accept: "text/event-stream" },
        });
        if (!response.ok || !response.body) {
          const message = await readErrorMessage(response);
          if (!controller.signal.aborted) onError?.(new Error(message));
          return;
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let eventName = "message";
        let dataLines: string[] = [];

        const deliver = (name: string, rawData: string) => {
          if (name === "value") {
            try {
              const parsed = JSON.parse(rawData) as { value?: T | null };
              callback(makeSnapshot<T>((parsed.value ?? null) as T | null));
            } catch {
              // Ignore malformed frame.
            }
          }
        };

        while (!controller.signal.aborted) {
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
                deliver(eventName, dataLines.join("\n"));
                dataLines = [];
              }
              eventName = "message";
              continue;
            }
            if (line.startsWith(":")) continue;
            if (line.startsWith("event:")) eventName = line.slice(6).trim();
            else if (line.startsWith("data:")) dataLines.push(line.slice(5).trimStart());
          }
        }
        try {
          reader.releaseLock();
        } catch {
          // Ignore.
        }
      } catch (error) {
        if (controller.signal.aborted) return;
        if (error instanceof Error && error.name === "AbortError") return;
        // Network hiccup; retry below.
      }

      if (!controller.signal.aborted) {
        await new Promise((resolve) => setTimeout(resolve, 1500));
      }
    }
  })();

  return () => controller.abort();
}

export async function set(target: RtdbRef, value: unknown): Promise<void> {
  const response = await fetch("/api/data/write", {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path: target.path, op: "set", value }),
  });
  if (!response.ok) throw new Error(await readErrorMessage(response));
}

export async function update(target: RtdbRef, changes: unknown): Promise<void> {
  const response = await fetch("/api/data/write", {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path: target.path, op: "update", value: changes }),
  });
  if (!response.ok) throw new Error(await readErrorMessage(response));
}

export async function remove(target: RtdbRef): Promise<void> {
  const response = await fetch("/api/data/write", {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path: target.path, op: "remove" }),
  });
  if (!response.ok) throw new Error(await readErrorMessage(response));
}
