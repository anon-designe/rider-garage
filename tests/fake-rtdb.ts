/**
 * In-memory fake of the Firebase Realtime Database REST API for unit tests.
 * Intercepts global fetch so server helpers run without network access.
 */

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

export class FakeRtdb {
  store: Record<string, unknown> = {};
  requests: Array<{ method: string; path: string; search: string }> = [];
  private originalFetch: typeof fetch | null = null;

  install(): void {
    if (this.originalFetch) return;
    this.originalFetch = globalThis.fetch;
    globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      return this.handleFetch(url, init);
    }) as typeof fetch;
  }

  restore(): void {
    if (this.originalFetch) {
      globalThis.fetch = this.originalFetch;
      this.originalFetch = null;
    }
  }

  /** Read/write the store directly (paths without leading/trailing slash). */
  getValue(path: string): unknown {
    return getAtPath(this.store, splitPath(path));
  }

  setValue(path: string, value: unknown): void {
    setAtPath(this.store, splitPath(path), value);
  }

  private async handleFetch(url: string, init?: RequestInit): Promise<Response> {
    const parsed = new URL(url);
    const path = decodePath(parsed.pathname);
    const method = (init?.method || "GET").toUpperCase();
    this.requests.push({ method, path, search: parsed.search });

    // Firebase SSE stream: emit the current value as a put event then close.
    if (parsed.searchParams.get("stream") === "true") {
      const data = this.getValue(path);
      const frame = `event: put\ndata: ${JSON.stringify({ path: "/", data })}\n\n`;
      const encoder = new TextEncoder();
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(encoder.encode(frame));
          controller.close();
        },
      });
      return new Response(body, {
        status: 200,
        headers: { "Content-Type": "text/event-stream" },
      });
    }

    const bodyText = typeof init?.body === "string" ? init.body : undefined;
    const body = bodyText ? (JSON.parse(bodyText) as unknown) : undefined;

    if (method === "GET") {
      const value = this.getValue(path);
      return jsonResponse(value === undefined ? null : value);
    }
    if (method === "PUT") {
      this.setValue(path, body === undefined ? null : body);
      return jsonResponse(body ?? null);
    }
    if (method === "PATCH") {
      const current = this.getValue(path);
      const next =
        current && typeof current === "object" && !Array.isArray(current)
          ? { ...(current as Record<string, unknown>) }
          : {};
      if (body && typeof body === "object" && !Array.isArray(body)) {
        for (const [key, value] of Object.entries(body as Record<string, unknown>)) {
          if (value === null || value === undefined) delete next[key];
          else next[key] = value;
        }
      }
      this.setValue(path, next);
      return jsonResponse(next);
    }
    if (method === "DELETE") {
      this.setValue(path, undefined);
      return jsonResponse(null);
    }
    return jsonResponse({ error: `Unsupported method ${method}` }, 405);
  }
}

function jsonResponse(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value === undefined ? null : value), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function splitPath(path: string): string[] {
  return path.split("/").filter(Boolean);
}

function decodePath(pathname: string): string {
  let clean = pathname.replace(/^\/+/, "");
  if (clean.endsWith(".json")) clean = clean.slice(0, -".json".length);
  return clean
    .split("/")
    .filter(Boolean)
    .map((part) => decodeURIComponent(part))
    .join("/");
}

export function getAtPath(root: unknown, segments: string[]): unknown {
  let current: unknown = root;
  for (const segment of segments) {
    if (current === null || current === undefined || typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}

export function setAtPath(root: Record<string, unknown>, segments: string[], value: unknown): void {
  if (segments.length === 0) {
    if (value && typeof value === "object") {
      for (const key of Object.keys(root)) delete root[key];
      Object.assign(root, value as Record<string, unknown>);
    }
    return;
  }
  let current = root;
  for (let i = 0; i < segments.length - 1; i++) {
    const segment = segments[i];
    const next = current[segment];
    if (!next || typeof next !== "object" || Array.isArray(next)) {
      current[segment] = {};
    }
    current = current[segment] as Record<string, unknown>;
  }
  const last = segments[segments.length - 1];
  if (value === undefined || value === null) delete current[last];
  else current[last] = value;
}
