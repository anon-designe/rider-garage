import { readSessionUser, fail } from "@/lib/web-auth";
import { checkDataAccess, sanitizeDataForPath } from "@/lib/data-acl";
import {
  isValidDbPath,
  normalizeDbPath,
  parseDataQuery,
  applyDataQuery,
  dbGet,
  dbPut,
  dbPatch,
  dbDelete,
  readFirebaseStream,
  applyFirebaseStreamEvent,
} from "@/lib/server-db";

const MAX_WRITE_BYTES = 512 * 1024;

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

async function authenticate(request: Request) {
  const session = await readSessionUser(request);
  if (!session) return null;
  return session;
}

export async function handleDataRead(request: Request): Promise<Response> {
  try {
    const session = await authenticate(request);
    if (!session) return fail(401, "Not authenticated");

    const url = new URL(request.url);
    const path = normalizeDbPath(url.searchParams.get("path") || "");
    if (!isValidDbPath(path)) return fail(400, "Invalid path");

    const access = checkDataAccess(session.user, path, "read");
    if (!access.allowed) return fail(access.status || 403, access.reason || "Access denied");

    const raw = await dbGet<unknown>(path);
    const filtered = applyDataQuery(raw, parseDataQuery(url.searchParams));
    const safe = sanitizeDataForPath(path, filtered);
    return json({ success: true, value: safe ?? null });
  } catch (error) {
    console.error("data read error:", error);
    return fail(500, "Could not load data");
  }
}

export async function handleDataWrite(request: Request): Promise<Response> {
  try {
    const session = await authenticate(request);
    if (!session) return fail(401, "Not authenticated");

    const text = await request.text();
    if (Buffer.byteLength(text, "utf8") > MAX_WRITE_BYTES) {
      return fail(413, "Request body too large");
    }
    let body: { path?: unknown; op?: unknown; value?: unknown };
    try {
      body = JSON.parse(text) as typeof body;
    } catch {
      return fail(400, "Invalid JSON body");
    }

    const path = normalizeDbPath(typeof body.path === "string" ? body.path : "");
    if (!path || !isValidDbPath(path)) return fail(400, "Invalid path");

    const op = body.op;
    if (op !== "set" && op !== "update" && op !== "remove") {
      return fail(400, "Invalid operation");
    }

    const access = checkDataAccess(session.user, path, "write");
    if (!access.allowed) return fail(access.status || 403, access.reason || "Access denied");

    if (op === "remove") {
      await dbDelete(path);
      return json({ success: true });
    }

    if (body.value === undefined || body.value === null || typeof body.value !== "object") {
      return fail(400, "Write value must be an object");
    }
    // Never allow plain-text passwords to be written through the data API.
    if (path === "users" || path.startsWith("users/")) {
      const candidate = body.value as Record<string, unknown>;
      if (typeof candidate.password === "string" && candidate.password.length > 0) {
        const isPbkdf2 = /^pbkdf2-sha256\$\d+\$[0-9a-f]{32}\$[0-9a-f]{64}$/i.test(candidate.password);
        const isLegacy = /^[0-9a-f]{32}:[0-9a-f]{64}$/.test(candidate.password);
        if (!isPbkdf2 && !isLegacy) {
          return fail(400, "Passwords must be hashed before saving");
        }
      }
    }
    if (op === "update") await dbPatch(path, body.value);
    else await dbPut(path, body.value);

    return json({ success: true });
  } catch (error) {
    console.error("data write error:", error);
    return fail(500, "Could not save data");
  }
}

export async function handleDataStream(request: Request): Promise<Response> {
  const session = await authenticate(request);
  if (!session) return fail(401, "Not authenticated");

  const url = new URL(request.url);
  const path = normalizeDbPath(url.searchParams.get("path") || "");
  if (!isValidDbPath(path) || !path) return fail(400, "Invalid path");

  const access = checkDataAccess(session.user, path, "read");
  if (!access.allowed) return fail(access.status || 403, access.reason || "Access denied");

  const query = parseDataQuery(url.searchParams);
  const encoder = new TextEncoder();
  const upstreamAbort = new AbortController();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      const close = () => {
        if (closed) return;
        closed = true;
        upstreamAbort.abort();
        try {
          controller.close();
        } catch {
          // Already closed.
        }
      };

      const abortListener = () => close();
      request.signal.addEventListener("abort", abortListener, { once: true });

      const sendValue = (value: unknown) => {
        if (closed) return;
        const safe = sanitizeDataForPath(path, value);
        const payload = `event: value\ndata: ${JSON.stringify({ value: safe ?? null })}\n\n`;
        controller.enqueue(encoder.encode(payload));
      };

      try {
        let current: unknown = null;
        for await (const message of readFirebaseStream(path, upstreamAbort.signal)) {
          if (closed) break;
          current = applyFirebaseStreamEvent(current, message);
          const filtered = applyDataQuery(current, query);
          sendValue(filtered ?? null);
        }
      } catch (error) {
        if (!closed) {
          const message = error instanceof Error ? error.message : "Stream error";
          try {
            controller.enqueue(encoder.encode(`event: error\ndata: ${JSON.stringify({ message })}\n\n`));
          } catch {
            // Ignore enqueue failures.
          }
        }
      } finally {
        request.signal.removeEventListener("abort", abortListener);
        close();
      }
    },
    cancel() {
      upstreamAbort.abort();
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
