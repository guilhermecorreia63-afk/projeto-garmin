import { cookies } from "next/headers";
import { stravaAuthorizeUrl } from "../../../../../lib/providers/strava";
import { ensureAthletes, getAthlete } from "../../../../../lib/db";

export const runtime = "nodejs";

export async function GET(request: Request) {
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
