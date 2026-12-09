import { z } from "zod";
import { apiError, json, readBody } from "@/lib/api-utils";
import { sameOriginRequest } from "@/lib/coach-auth";
import {
  removeAthleteGarminKey,
  setAthleteGarminKey,
} from "@/lib/athlete-accounts";
import { requireAthleteSession } from "@/lib/athlete-session";
export const runtime = "nodejs";
const schema = z.object({
  apiKey: z
    .string()
    .trim()
    .min(16)
    .max(4096)
    .refine((value) => !/\s/.test(value), "A chave não pode conter espaços."),
});
export async function POST(request: Request) {
  if (!sameOriginRequest(request))
    return json({ error: "Origem não autorizada." }, 403);
  try {
    const session = await requireAthleteSession(request);
    const { apiKey } = await readBody(request, schema);
    const connectionLabel = await setAthleteGarminKey(
      session.athleteId,
      apiKey,
    );
    return json({ ok: true, connectionLabel });
  } catch (error) {
    return apiError(error);
  }
}
export async function DELETE(request: Request) {
  if (!sameOriginRequest(request))
    return json({ error: "Origem não autorizada." }, 403);
  try {
    const session = await requireAthleteSession(request);
    await removeAthleteGarminKey(session.athleteId);
    return json({ ok: true, connected: false });
  } catch (error) {
    return apiError(error);
  }
}
