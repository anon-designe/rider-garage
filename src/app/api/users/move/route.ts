import { readSessionUser, fail, preflightResponse } from "@/lib/web-auth";
import { checkDataAccess, type DataOp } from "@/lib/data-acl";
import { dbGet, dbPut, dbDelete } from "@/lib/server-db";
import type { StoredUser } from "@/lib/web-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ID_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

export async function POST(request: Request): Promise<Response> {
  try {
    const session = await readSessionUser(request);
    if (!session) return fail(401, "Not authenticated");

    const access: ReturnType<typeof checkDataAccess> = checkDataAccess(
      session.user,
      "users",
      "write" as DataOp,
    );
    if (!access.allowed) return fail(access.status || 403, access.reason || "Access denied");

    let body: { oldId?: unknown; newId?: unknown };
    try {
      body = (await request.json()) as typeof body;
    } catch {
      return fail(400, "Invalid JSON body");
    }
    const oldId = typeof body.oldId === "string" ? body.oldId.trim() : "";
    const newId = typeof body.newId === "string" ? body.newId.trim() : "";
    if (!ID_PATTERN.test(oldId) || !ID_PATTERN.test(newId)) return fail(400, "Invalid user ID");
    if (oldId === newId) return fail(400, "New ID must be different");

    const oldUser = await dbGet<StoredUser>(`users/${oldId}`);
    if (!oldUser) return fail(404, "User not found");
    if (oldUser.role === "admin") return fail(403, "Cannot change the ID of an Admin user");

    const existing = await dbGet<StoredUser>(`users/${newId}`);
    if (existing) return fail(409, "A user with the new ID already exists");

    await dbPut(`users/${newId}`, oldUser);
    await dbDelete(`users/${oldId}`);

    return json({ success: true, garageId: oldUser.garageId || null });
  } catch (error) {
    console.error("user move error:", error);
    return fail(500, "Could not change user ID");
  }
}

export function OPTIONS(): Response {
  return preflightResponse();
}
