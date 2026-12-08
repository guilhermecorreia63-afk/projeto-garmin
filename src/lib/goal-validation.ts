import { z } from "zod";
import { dateSchema } from "./management-validation";

const nullablePositive = z.number().finite().positive().max(100000).nullable();
export const goalInputSchema = z
  .object({
    title: z.string().trim().min(3, "Informe um nome para a meta.").max(100),
    goalType: z.enum(["distance", "frequency", "race"]),
    startDate: dateSchema,
    endDate: dateSchema,
    targetDistanceKm: nullablePositive,
    targetSessionsPerWeek: z.number().int().min(1).max(14).default(4),
    raceName: z.string().trim().max(120).nullable(),
    raceDate: dateSchema.nullable(),
    raceDistanceKm: nullablePositive,
    targetPaceSPerKm: z.number().finite().positive().max(7200).nullable(),
  })
  .refine((value) => value.endDate >= value.startDate, {
    path: ["endDate"],
    message: "A data final deve ser igual ou posterior à data inicial.",
  })
  .refine(
    (value) => value.goalType !== "distance" || value.targetDistanceKm !== null,
    {
      path: ["targetDistanceKm"],
      message: "Informe a distância acumulada da meta.",
    },
  )
  .refine(
    (value) =>
      value.goalType !== "race" ||
      (!!value.raceName && value.raceDate !== null),
    { path: ["raceName"], message: "Informe o nome e a data da prova." },
  )
  .refine(
    (value) =>
      value.raceDate === null ||
      (value.goalType === "race" &&
        value.raceDate >= value.startDate &&
        value.raceDate <= value.endDate),
    {
      path: ["raceDate"],
      message: "A prova deve ocorrer dentro do período da meta.",
    },
  );
