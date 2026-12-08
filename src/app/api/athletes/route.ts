import { ensureAthletes, listAthletes, createAthlete } from "@/lib/athletes";
import { localOnly } from "@/lib/security";
import { apiError, json, readBody } from "@/lib/api-utils";
import { athleteInputSchema } from "@/lib/management-validation";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  const denied = localOnly(request);
  if (denied) return denied;
  try {
    await ensureAthletes();
    return json({ athletes: await listAthletes() });
  } catch (error) {
    return apiError(error);
  }
}
export async function POST(request: Request) {
  const denied = localOnly(request);
  if (denied) return denied;
  try {
    const input = await readBody(request, athleteInputSchema);
    await ensureAthletes();
    return json(await createAthlete(input), 201);
  } catch (error) {
    return apiError(error);
  }
}
