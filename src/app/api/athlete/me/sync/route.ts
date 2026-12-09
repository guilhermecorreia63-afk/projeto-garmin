import { apiError, json } from "@/lib/api-utils";
import { sameOriginRequest } from "@/lib/coach-auth";
import { requireAthleteSession } from "@/lib/athlete-session";
import { synchronize } from "@/lib/garmin/sync";
export const runtime = "nodejs";
export const maxDuration = 240;
export async function POST(request: Request) {
  if (!sameOriginRequest(request))
    return json({ error: "Origem não autorizada." }, 403);
  try {
    const session = await requireAthleteSession(request);
    return json(await synchronize(session.athleteId));
  } catch (error) {
    return apiError(error);
  }
}
