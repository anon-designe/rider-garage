import { handleHealth, preflight } from "@/lib/couriertrack/backend";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  return handleHealth();
}

export function OPTIONS(): Response {
  return preflight();
}
