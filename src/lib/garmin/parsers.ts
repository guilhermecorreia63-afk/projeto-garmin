import { z } from "zod";
import type { Activity, Health } from "../types";
import { parseGarminWorkoutEvidence } from "./workout-evidence";

const object = z.record(z.string(), z.unknown());
const number = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : null;
const positive = (value: unknown): number | null => {
  const n = number(value);
  return n && n > 0 ? n : null;
};
const record = (value: unknown): Record<string, unknown> =>
  object.safeParse(value).data ?? {};
const score = (value: unknown): number | null => {
  const n = number(value);
  return n !== null && n <= 100 ? n : null;
};
export const activitySchema = z
  .object({
    activityId: z.union([
      z.string().min(1),
      z.number().int().nonnegative().refine(Number.isSafeInteger),
    ]),
    startTimeGMT: z.string().min(10),
    activityType: z.object({ typeKey: z.string() }).passthrough(),
  })
  .passthrough();

export function parseActivity(input: unknown): Activity {
  const raw = activitySchema.parse(input);
  const timestamp = /(?:Z|[+-]\d{2}:\d{2})$/.test(raw.startTimeGMT)
    ? raw.startTimeGMT
    : `${raw.startTimeGMT.replace(" ", "T")}Z`;
  if (!Number.isFinite(Date.parse(timestamp)))
    throw new Error("Data de atividade invalida");
  const summaries = Array.isArray(raw.splitSummaries) ? raw.splitSummaries : [];
  const exerciseSets = Array.isArray(raw.summarizedExerciseSets)
    ? raw.summarizedExerciseSets
    : [];
  const workout = parseGarminWorkoutEvidence(raw);
  return {
    id: String(raw.activityId),
    name:
      typeof raw.activityName === "string" ? raw.activityName : "Treino Garmin",
    type: raw.activityType.typeKey,
    start: new Date(timestamp).toISOString(),
    distance: number(raw.distance) ?? 0,
    duration: number(raw.duration) ?? 0,
    averageHR: positive(raw.averageHR),
    maxHR: positive(raw.maxHR),
    averageSpeed: positive(raw.averageSpeed),
    aerobicEffect: number(raw.aerobicTrainingEffect),
    anaerobicEffect: number(raw.anaerobicTrainingEffect),
    load: number(raw.activityTrainingLoad),
    zones: [1, 2, 3, 4, 5].map((i) => number(raw[`hrTimeInZone_${i}`])),
    cadence: positive(raw.averageRunningCadenceInStepsPerMinute),
    verticalOscillation: positive(raw.avgVerticalOscillation),
    groundContactTime: positive(raw.avgGroundContactTime),
    sets: number(raw.totalSets),
    reps: number(raw.totalReps),
    movingTime: number(raw.movingDuration) ?? number(raw.movingTime),
    elapsedTime:
      number(raw.elapsedDuration) ??
      number(raw.elapsedTime) ??
      number(raw.duration),
    pauseCount: number(raw.pauseCount),
    pausedTime: number(raw.pausedDuration),
    elevationGain: number(raw.elevationGain),
    averageCadence:
      positive(raw.averageRunningCadenceInStepsPerMinute) ??
      positive(raw.averageBikeCadence),
    averagePower: positive(raw.averagePower),
    strideLength: positive(raw.avgStrideLength),
    sourceProvider: "garmin",
    workoutEvidence: workout.evidence,
    chronologicalLaps: workout.laps,
    blocks: [...summaries, ...exerciseSets].map((v, i) => {
      const s = record(v);
      return {
        label:
          typeof s.splitType === "string"
            ? s.splitType
            : typeof s.category === "string"
              ? s.category
              : `Bloco ${i + 1}`,
        duration: number(s.duration),
        distance: number(s.distance),
        reps: number(s.reps) ?? number(s.repetitionCount),
      };
    }),
  };
}

export function parseHealth(
  date: string,
  dailyInput: unknown,
  sleepInput: unknown,
): Health {
  const daily = dailyInput === null ? {} : object.parse(dailyInput);
  const sleepEnvelope = sleepInput === null ? {} : object.parse(sleepInput);
  const sleep = sleepEnvelope.dailySleepDTO
    ? object.parse(sleepEnvelope.dailySleepDTO)
    : sleepEnvelope;
  if (daily.calendarDate && daily.calendarDate !== date)
    throw new Error("Resumo com data divergente");
  if (sleep.calendarDate && sleep.calendarDate !== date)
    throw new Error("Sono com data divergente");
  const overall = record(record(sleep.sleepScores).overall);
  return {
    date,
    rhr: positive(daily.restingHeartRate),
    rhr7: positive(daily.lastSevenDaysAvgRestingHeartRate),
    batteryWake: score(daily.bodyBatteryAtWakeTime),
    batteryNow: score(daily.bodyBatteryMostRecentValue),
    batteryCharged: number(daily.bodyBatteryChargedValue),
    batteryDrained: number(daily.bodyBatteryDrainedValue),
    batteryHigh: score(daily.bodyBatteryHighestValue),
    batteryLow: score(daily.bodyBatteryLowestValue),
    steps: number(daily.totalSteps),
    dailyStepGoal: positive(daily.dailyStepGoal),
    stress: score(daily.averageStressLevel),
    maxStress: score(daily.maxStressLevel),
    stressSeconds: number(daily.totalStressDuration),
    activeSeconds: number(daily.activeSeconds),
    highlyActiveSeconds: number(daily.highlyActiveSeconds),
    activeCalories: positive(daily.activeKilocalories),
    minHeartRate: positive(daily.minHeartRate),
    maxHeartRate: positive(daily.maxHeartRate),
    sleepSeconds: positive(sleep.sleepTimeSeconds),
    deep: number(sleep.deepSleepSeconds),
    light: number(sleep.lightSleepSeconds),
    rem: number(sleep.remSleepSeconds),
    sleepScore: score(overall.value),
  };
}
