import { addConsultationNote } from "@/lib/athletes";
import { localOnly } from "@/lib/security";
import { apiError, json, readBody } from "@/lib/api-utils";
import { consultationNoteSchema } from "@/lib/management-validation";
import { requireAthlete } from "@/lib/management-service";
export const runtime = "nodejs";
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const denied = localOnly(request);
  if (denied) return denied;
  try {
    const { id } = await context.params;
    await requireAthlete(id, true);
    const { text } = await readBody(request, consultationNoteSchema);
    return json(await addConsultationNote(id, text), 201);
  } catch (error) {
    return apiError(error);
  }
}
