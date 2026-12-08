import { z } from "zod";
import { modalities } from "./management-types";
import { dayKey } from "./dates";

export const dateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Data deve usar AAAA-MM-DD")
  .refine((value) => {
    const parsed = new Date(`${value}T12:00:00Z`);
    return (
      Number.isFinite(parsed.getTime()) &&
      parsed.toISOString().slice(0, 10) === value
    );
  }, "Data invalida");
const optionalPositive = z.number().finite().positive().max(100000).nullable();
export const planSchema = z
  .object({
    modality: z.enum(modalities),
    distanceKm: optionalPositive,
    durationMinutes: optionalPositive,
    movedFrom: dateSchema.optional(),
    movedTo: dateSchema.optional(),
  })
  .refine(
    (plan) =>
      plan.modality !== "Descanso" ||
      (plan.distanceKm === null && plan.durationMinutes === null),
    "Descanso nao deve conter metas de treino",
  );
export const scheduleSchema = z.object({
  effectiveFrom: dateSchema,
  week: z
    .record(z.string(), planSchema)
    .refine(
      (week) =>
        Object.keys(week).length === 7 &&
        ["1", "2", "3", "4", "5", "6", "7"].every((d) => !!week[d]),
      "Configure os sete dias da semana",
    ),
  exceptions: z
    .record(dateSchema, planSchema)
    .refine((v) => Object.keys(v).length <= 730, "Limite de excecoes excedido"),
});
export const athleteInputSchema = z
  .object({
    name: z.string().trim().min(2, "Informe o nome do aluno").max(120),
    email: z
      .union([z.literal(""), z.string().email("Email invalido")])
      .default(""),
    whatsapp: z
      .string()
      .trim()
      .max(25)
      .refine(
        (value) =>
          !value ||
          (/^\+?[\d\s()-]+$/.test(value) &&
            value.replace(/\D/g, "").length >= 10 &&
            value.replace(/\D/g, "").length <= 15),
        "Use WhatsApp com DDI e 10 a 15 digitos",
      )
      .default(""),
    level: z.enum(["Iniciante", "Intermediário", "Avançado"]),
    schedule: scheduleSchema,
    raceName: z.string().trim().max(200).default(""),
    raceDate: dateSchema.nullable(),
    raceDistanceKm: optionalPositive,
    racePace: z.number().finite().positive().max(60).nullable(),
    coachNotes: z.string().trim().max(10000).default(""),
    apiKey: z
      .string()
      .trim()
      .max(4096)
      .refine(
        (v) => v === "" || (v.length >= 16 && !/\s/.test(v)),
        "Chave Garmin invalida",
      )
      .optional()
      .transform((v) => v || undefined),
    clearApiKey: z.boolean().optional(),
  })
  .refine(
    (v) => !(v.apiKey && v.clearApiKey),
    "Escolha uma nova chave ou remova a atual, nao ambos",
  );
export const scheduleChangeSchema = z.union([
  z.object({
    from: dateSchema,
    to: dateSchema,
    mode: z.enum(["move", "swap"]),
  }),
  z
    .object({ date: dateSchema, plan: planSchema })
    .refine(
      (v) => !v.plan.movedFrom && !v.plan.movedTo,
      "Marcadores de remanejamento sao gerenciados automaticamente",
    ),
]);
export const consultationNoteSchema = z.object({
  text: z.string().trim().min(1, "Escreva a anotacao da consulta").max(10000),
});
export function today() {
  return dayKey(new Date());
}
