import { z } from "zod";
import type { WorkoutEvidence } from "./workout-analysis-types";
const positive = z.number().finite().positive();
const offset = z.number().finite().nonnegative().max(864000);
const target = z
  .object({
    id: z.string().max(150),
    label: z.string().max(200),
    type: z.enum(["warmup", "work", "recovery", "cooldown", "rest", "other"]),
    lapIndex: z.number().int().nonnegative().nullable(),
    startOffsetS: offset.nullable(),
    endOffsetS: offset.nullable(),
    paceMinSPerKm: positive.max(7200),
    paceMaxSPerKm: positive.max(7200),
    repetition: z.number().int().positive().nullable(),
    source: z.string().max(200),
    originalStepIndex:z.number().int().nonnegative().nullable().optional(),
    lapIndices:z.array(z.number().int().nonnegative()).min(1).max(5000).optional(),
  })
  .refine(
    (v) =>
      v.paceMinSPerKm <= v.paceMaxSPerKm &&
      (v.startOffsetS === null ||
        v.endOffsetS === null ||
        v.endOffsetS > v.startOffsetS),
  );
const schema = z.object({
  version: z.literal(1),
  lapOrigin: z.enum(["chronological", "aggregate", "unavailable"]),
  targetOrigin: z.string().max(200).nullable(),
  targets: z.array(target).max(300),
  samples: z
    .array(
      z.object({
        offsetS: offset,
        paceSPerKm: positive.max(7200).nullable(),
        heartRate: positive.max(260).nullable(),
      }),
    )
    .max(20000),
  warnings: z.array(z.string().max(400)).max(30),
});
export function emptyWorkoutEvidence(
  lapOrigin: WorkoutEvidence["lapOrigin"] = "unavailable",
): WorkoutEvidence {
  return {
    version: 1,
    lapOrigin,
    targetOrigin: null,
    targets: [],
    samples: [],
    warnings: [],
  };
}
export function decodeWorkoutEvidence(raw: unknown): WorkoutEvidence | null {
  const parsed = schema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}
