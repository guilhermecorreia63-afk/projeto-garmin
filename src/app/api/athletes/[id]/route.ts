import { updateAthlete } from "@/lib/athletes";
import { localOnly } from "@/lib/security";
import { apiError, json, readBody } from "@/lib/api-utils";
import { athleteInputSchema } from "@/lib/management-validation";
import { consultationData, requireAthlete } from "@/lib/management-service";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Context = { params: Promise<{ id: string }> };
export async function GET(request: Request, context: Context) {
  const denied = localOnly(request);
  if (denied) return denied;
  try {
    return json(await consultationData((await context.params).id));
  } catch (error) {
    return apiError(error);
  }
}
export async function PUT(request: Request, context: Context) {
  const denied = localOnly(request);
  if (denied) return denied;
  try {
    const { id } = await context.params;
    await requireAthlete(id, true);
    const input = await readBody(request, athleteInputSchema);
    return json(await updateAthlete(id, input));
  } catch (error) {
    return apiError(error);
  }
}
