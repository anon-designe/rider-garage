import {
  handleOwnTracksInfo,
  handleOwnTracksIngest,
  preflight,
} from "@/lib/couriertrack/backend";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ token: string }> };

/**
 * OwnTracks (iOS) HTTP mode endpoint:
 *   URL: https://<host>/api/track/owntracks/<token>
 * Each driver gets a private token (see scripts/ios-tracker-token.mjs). Locations are mirrored
 * into drivers/{driverId}/location so they appear on the Rider Garage map.
 */
export async function POST(request: Request, context: RouteContext): Promise<Response> {
  const { token } = await context.params;
  return handleOwnTracksIngest(request, decodeURIComponent(token));
}

export async function GET(_request: Request, context: RouteContext): Promise<Response> {
  const { token } = await context.params;
  return handleOwnTracksInfo(decodeURIComponent(token));
}

export function OPTIONS(): Response {
  return preflight();
}
