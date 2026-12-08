import { localOnly } from "@/lib/security";
import { requireAthlete } from "@/lib/management-service";
import { apiError, json } from "@/lib/api-utils";
import { refreshGarminWorkout } from "@/lib/garmin/workout-sync";
export const runtime = "nodejs";
export const maxDuration = 120;
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string; activityId: string }> },
) {
  const denied = localOnly(request);
  if (denied) return denied;
  try {
    const { id, activityId } = await context.params;
    await requireAthlete(id, true);
    return json(await refreshGarminWorkout(id, activityId));
  } catch (error) {
    return apiError(error);
  }
}
