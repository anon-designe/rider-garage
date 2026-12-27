import { handleSetupStatus, preflightResponse } from "@/lib/web-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  return handleSetupStatus();
}

export function OPTIONS(): Response {
  return preflightResponse();
}
