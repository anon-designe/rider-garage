import { handleDataRead } from "@/lib/data-api";
import { preflightResponse } from "@/lib/web-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  return handleDataRead(request);
}

export function OPTIONS(): Response {
  return preflightResponse();
}
