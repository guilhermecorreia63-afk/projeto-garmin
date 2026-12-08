import { cookies } from "next/headers";
import {
  exchangeStravaCode,
  verifyStravaState,
} from "../../../../../lib/providers/strava";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const cookieStore = await cookies();
  const state = new URL(request.url).searchParams.get("state") || "";
  const athleteId = verifyStravaState(
    state,
    cookieStore.get("strava_oauth_state")?.value || "",
  );
  cookieStore.delete("strava_oauth_state");
  const callbackUrl = new URL(request.url);
  const forwardedHost = request.headers.get("x-forwarded-host");
  const host = forwardedHost || request.headers.get("host") || callbackUrl.host;
  const localHost = /^(localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/.test(
    host,
  );
  const protocol =
    request.headers.get("x-forwarded-proto") ||
    callbackUrl.protocol.slice(0, -1);
  const base = new URL(
    "/",
    localHost
      ? `${protocol}://${host}`
      : process.env.APP_URL || callbackUrl.origin,
  );
  if (!athleteId) {
    base.searchParams.set("strava", "invalid_state");
    return Response.redirect(base, 303);
  }
  const query = new URL(request.url).searchParams;
  if (query.has("error") || !query.get("code")) {
    base.searchParams.set("strava", "denied");
    return Response.redirect(base, 303);
  }
  try {
    await exchangeStravaCode(query.get("code")!, athleteId);
    base.searchParams.set("strava", "connected");
  } catch {
    base.searchParams.set("strava", "error");
  }
  return Response.redirect(base, 303);
}
