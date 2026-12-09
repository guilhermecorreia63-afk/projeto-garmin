import { z } from "zod";
import { apiError, json, readBody } from "@/lib/api-utils";
import { sameOriginRequest } from "@/lib/coach-auth";
import { updateAthleteRace } from "@/lib/athlete-accounts";
import { requireAthleteSession } from "@/lib/athlete-session";
import { dateSchema } from "@/lib/management-validation";
export const runtime = "nodejs";
const schema = z
  .object({
    name: z.string().trim().max(120).nullable(),
    date: dateSchema.nullable(),
    distanceKm: z.number().finite().positive().max(500).nullable(),
    paceMinPerKm: z.number().finite().positive().max(60).nullable(),
  })
  .refine((v) => !v.name || v.date !== null, {
    path: ["date"],
    message: "Informe a data da prova.",
  })
  .refine((v) => v.date || (!v.name && !v.distanceKm && !v.paceMinPerKm), {
    path: ["name"],
    message: "Para remover a prova, limpe todos os campos.",
  });
export async function POST(request: Request) {
  if (!sameOriginRequest(request))
    return json({ error: "Origem não autorizada." }, 403);
  try {
    const session = await requireAthleteSession(request);
    const body = await readBody(request, schema);
    return json(await updateAthleteRace(session.athleteId, body));
  } catch (error) {
    return apiError(error);
  }
}
