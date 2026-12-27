import { handleVerifyPassword, preflightResponse } from "@/lib/web-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  return handleVerifyPassword(request);
}

export function OPTIONS(): Response {
  return preflightResponse();
}
