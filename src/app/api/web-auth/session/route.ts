import { handleSession, preflightResponse } from "@/lib/web-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  return handleSession(request);
}

export function OPTIONS(): Response {
  return preflightResponse();
}
