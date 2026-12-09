import { cookies } from "next/headers";
import { stravaAuthorizeUrl } from "../../../../../lib/providers/strava";
import { ensureAthletes, getAthlete } from "../../../../../lib/db";
import {
  coachAuthConfigured,
  coachRequestAuthorized,
} from "../../../../../lib/coach-auth";

export const runtime = "nodejs";

export async function GET(request: Request) {
  if (
    process.env.VERCEL &&
    (!coachAuthConfigured() || !coachRequestAuthorized(request))
  )
    return Response.json(
      { error: "Entre com a conta do treinador antes de conectar o Strava." },
      { status: 401 },
    );
  if (
    process.env.VERCEL &&
    request.headers.get("sec-fetch-site") === "cross-site"
  )
    return Response.json({ error: "Origem não autorizada." }, { status: 403 });
  try {
    const athleteId = new URL(request.url).searchParams.get("athleteId") || "";
    await ensureAthletes();
    if (!(await getAthlete(athleteId)))
      return Response.json(
        { error: "Atleta não encontrado." },
        { status: 404 },
      );
    const { url, state } = stravaAuthorizeUrl(athleteId);
    (await cookies()).set("strava_oauth_state", state, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      maxAge: 600,
      path: "/api/providers/strava",
    });
    return Response.redirect(url, 302);
  } catch {
    return Response.json(
      { error: "Não foi possível iniciar a conexão Strava." },
      { status: 500 },
    );
  }
}
