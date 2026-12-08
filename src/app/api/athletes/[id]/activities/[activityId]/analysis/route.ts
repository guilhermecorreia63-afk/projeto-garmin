import { localOnly } from "@/lib/security";
import { requireAthlete } from "@/lib/management-service";
import { apiError, json } from "@/lib/api-utils";
import { readWorkoutAnalysis } from "@/lib/workout-analysis-service";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string; activityId: string }> },
) {
  const denied = localOnly(request);
  if (denied) return denied;
  try {
    const { id, activityId } = await context.params;
    await requireAthlete(id);
    const analysis = await readWorkoutAnalysis(id, activityId);
    return analysis
      ? json(analysis)
      : json({ error: "Atividade não encontrada." }, 404);
  } catch (error) {
    return apiError(error);
  }
}
