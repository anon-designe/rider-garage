import { handleListSessions, preflight } from "@/lib/couriertrack/backend";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  return handleListSessions(request);
}

export function OPTIONS(): Response {
  return preflight();
}
