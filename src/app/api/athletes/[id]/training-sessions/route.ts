import { localOnly } from "@/lib/security";
import { apiError, json, readBody } from "@/lib/api-utils";
import { requireAthlete } from "@/lib/management-service";
import {
  listTrainingSessions,
  saveTrainingSession,
} from "@/lib/activity-store";
import { trainingSessionSchema } from "@/lib/training-validation";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const denied = localOnly(request);
  if (denied) return denied;
  try {
    const { id } = await context.params;
    await requireAthlete(id);
    return json({ sessions: await listTrainingSessions(id) });
  } catch (error) {
    return apiError(error);
  }
}
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const denied = localOnly(request);
  if (denied) return denied;
  try {
    const { id } = await context.params;
    await requireAthlete(id, true);
    const session = await readBody(request, trainingSessionSchema);
    return json({ id: await saveTrainingSession(id, session) }, 201);
  } catch (error) {
    return apiError(error);
  }
}
