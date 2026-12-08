import { localOnly } from "@/lib/security";
import { apiError, json, readBody } from "@/lib/api-utils";
import { requireAthlete } from "@/lib/management-service";
import { archiveGoal, listGoals, updateGoal } from "@/lib/goal-store";
import { goalInputSchema } from "@/lib/goal-validation";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function PUT(
  request: Request,
  context: { params: Promise<{ id: string; goalId: string }> },
) {
  const denied = localOnly(request);
  if (denied) return denied;
  try {
    const { id, goalId } = await context.params;
    const athlete = await requireAthlete(id, true);
    const input = await readBody(request, goalInputSchema);
    if (!(await updateGoal(id, goalId, input)))
      return json(
        { error: "Meta ativa não encontrada para este atleta." },
        404,
      );
    return json({
      goal: (await listGoals(id, athlete.profile.schedule)).find(
        (item) => item.goal.id === goalId,
      ),
    });
  } catch (error) {
    return apiError(error);
  }
}
export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string; goalId: string }> },
) {
  const denied = localOnly(request);
  if (denied) return denied;
  try {
    const { id, goalId } = await context.params;
    await requireAthlete(id, true);
    return (await archiveGoal(id, goalId))
      ? json({ ok: true })
      : json({ error: "Meta ativa não encontrada para este atleta." }, 404);
  } catch (error) {
    return apiError(error);
  }
}
