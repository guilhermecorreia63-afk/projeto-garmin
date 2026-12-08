import { updateAthlete } from "@/lib/athletes";
import { localOnly } from "@/lib/security";
import { apiError, ApiError, json, readBody } from "@/lib/api-utils";
import { scheduleChangeSchema } from "@/lib/management-validation";
import { requireAthlete } from "@/lib/management-service";
import { reschedule } from "@/lib/attendance";
export const runtime = "nodejs";
export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const denied = localOnly(request);
  if (denied) return denied;
  try {
    const { id } = await context.params;
    const record = await requireAthlete(id, true);
    const change = await readBody(request, scheduleChangeSchema);
    let schedule = record.profile.schedule;
    if ("from" in change) {
      try {
        schedule = reschedule(schedule, change.from, change.to, change.mode);
      } catch {
        throw new ApiError(
          400,
          "Remanejamento invalido. Use dias diferentes da mesma semana; para ocupar um dia com treino, escolha trocar.",
        );
      }
    } else {
      const existing = schedule.exceptions[change.date];
      const plan = {
        ...change.plan,
        ...(existing?.movedFrom ? { movedFrom: existing.movedFrom } : {}),
        ...(existing?.movedTo ? { movedTo: existing.movedTo } : {}),
      };
      schedule = {
        ...schedule,
        exceptions: { ...schedule.exceptions, [change.date]: plan },
      };
    }
    return json(await updateAthlete(id, { ...record.profile, schedule }));
  } catch (error) {
    return apiError(error);
  }
}
