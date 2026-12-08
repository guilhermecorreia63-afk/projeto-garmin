import { z } from "zod";
export const trainingBlockSchema = z
  .object({
    position: z.number().int().min(1).max(100),
    type: z.enum([
      "warmup",
      "work",
      "recovery",
      "cooldown",
      "steady",
      "rest",
      "other",
    ]),
    targetDistanceM: z.number().positive().max(100000).nullable(),
    targetDurationS: z.number().positive().max(86400).nullable(),
    targetPaceMinSPerKm: z.number().positive().max(3600).nullable(),
    targetPaceMaxSPerKm: z.number().positive().max(3600).nullable(),
    label: z.string().trim().max(100),
  })
  .refine(
    (v) =>
      v.targetPaceMinSPerKm === null ||
      v.targetPaceMaxSPerKm === null ||
      v.targetPaceMinSPerKm <= v.targetPaceMaxSPerKm,
    "Pace minimo deve ser menor ou igual ao pace maximo",
  )
  .refine(
    (v) =>
      v.targetDistanceM !== null ||
      v.targetDurationS !== null ||
      v.type === "rest",
    "Informe distancia ou duracao do bloco",
  );
export const trainingSessionSchema = z
  .object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    modality: z.enum([
      "Corrida",
      "Longão",
      "Força",
      "Natação",
      "Ciclismo",
      "Descanso",
    ]),
    title: z.string().trim().max(180).optional(),
    notes: z.string().trim().max(3000).optional(),
    blocks: z.array(trainingBlockSchema).max(40),
  })
  .refine(
    (v) =>
      v.modality === "Corrida" ||
      v.modality === "Longão" ||
      v.blocks.length === 0,
    "Blocos de pace por km exigem sessão de corrida/longão",
  );
export const trainingMatchSchema = z.object({
  sessionId: z.string().uuid(),
  activityId: z.string().uuid(),
});
