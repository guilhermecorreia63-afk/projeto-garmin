import { localOnly } from "@/lib/security";
import { apiError, json, readBody } from "@/lib/api-utils";
import { requireAthlete } from "@/lib/management-service";
import { createGoal, listGoals } from "@/lib/goal-store";
import { goalInputSchema } from "@/lib/goal-validation";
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
    const athlete = await requireAthlete(id);
    return json({ goals: await listGoals(id, athlete.profile.schedule) });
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
    const athlete = await requireAthlete(id, true);
    const input = await readBody(request, goalInputSchema);
    const goalId = await createGoal(id, input);
    if (!goalId) return json({ error: "Atleta não encontrado." }, 404);
    return json(
      {
        goal: (await listGoals(id, athlete.profile.schedule)).find(
          (item) => item.goal.id === goalId,
        ),
      },
      201,
    );
  } catch (error) {
    return apiError(error);
  }
}
