import { handleAutomationEvent, preflight } from "@/lib/couriertrack/backend";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  return handleAutomationEvent(request);
}

export function OPTIONS(): Response {
  return preflight();
}
