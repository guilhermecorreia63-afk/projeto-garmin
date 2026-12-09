import type { Activity, Athlete, Health } from "../src/lib/types";

export const garminActivity = (overrides: Record<string, unknown> = {}) => ({
  activityId: 9007199254740000,
  activityName: "Corrida sintética",
  startTimeGMT: "2026-11-13 12:00:00",
  activityType: { typeKey: "running" },
  distance: 5000,
  duration: 1500,
  averageSpeed: 3.333,
  averageHR: 145,
  maxHR: 170,
  aerobicTrainingEffect: 3.2,
  anaerobicTrainingEffect: 0.4,
  activityTrainingLoad: 60,
  hrTimeInZone_1: 100,
  hrTimeInZone_2: 200,
  hrTimeInZone_3: 300,
  hrTimeInZone_4: 400,
  hrTimeInZone_5: 500,
  totalSets: 2,
  totalReps: 20,
  summarizedExerciseSets: [
    { category: "Strength", duration: 120, distance: 0, reps: 10 },
  ],
  splitSummaries: [{ splitType: "LAP", duration: 750, distance: 2500 }],
  ...overrides,
});

export const dailySleep = (overrides: Record<string, unknown> = {}) => ({
  calendarDate: "2026-11-13",
  sleepTimeSeconds: 7 * 3600,
  deepSleepSeconds: 3600,
  lightSleepSeconds: 2 * 3600,
  remSleepSeconds: 2 * 3600,
  sleepScores: { overall: { value: 82 } },
  ...overrides,
});

export const dailySummary = (overrides: Record<string, unknown> = {}) => ({
  calendarDate: "2026-11-13",
  restingHeartRate: 55,
  lastSevenDaysAvgRestingHeartRate: 50,
  bodyBatteryAtWakeTime: 80,
  bodyBatteryMostRecentValue: 60,
  bodyBatteryChargedValue: 40,
  bodyBatteryDrainedValue: 3,
  bodyBatteryHighestValue: 82,
  bodyBatteryLowestValue: 35,
  totalSteps: 8000,
  dailyStepGoal: 10000,
  averageStressLevel: 25,
  maxStressLevel: 70,
  totalStressDuration: 3000,
  activeSeconds: 5000,
  highlyActiveSeconds: 1200,
  activeKilocalories: 450,
  minHeartRate: 45,
  maxHeartRate: 180,
  ...overrides,
});

export function activity(overrides: Partial<Activity> = {}): Activity {
  return {
    id: "synthetic",
    name: "Corrida sintética",
    type: "running",
    start: "2026-11-13T12:00:00.000Z",
    distance: 5000,
    duration: 1500,
    averageHR: 145,
    maxHR: 170,
    averageSpeed: 3.333,
    aerobicEffect: 3.2,
    anaerobicEffect: 0.4,
    load: 60,
    zones: [100, 200, 300, 400, 500],
    cadence: null,
    verticalOscillation: null,
    groundContactTime: null,
    sets: null,
    reps: null,
    blocks: [],
    ...overrides,
  };
}

export function health(overrides: Partial<Health> = {}): Health {
  return {
    date: "2026-11-13",
    rhr: 55,
    rhr7: 50,
    batteryWake: 80,
    batteryNow: 60,
    steps: 8000,
    stress: 25,
    sleepSeconds: 7 * 3600,
    deep: 3600,
    light: 2 * 3600,
    rem: 2 * 3600,
    sleepScore: 82,
    ...overrides,
  };
}

export function athlete(
  activities: Activity[] = [],
  options: Partial<Athlete> = {},
): Athlete {
  return {
    id: "synthetic-athlete",
    name: "Atleta sintético",
    profile: "running",
    demo: true,
    activities,
    health: [],
    coverageStart: "2026-10-17",
    coverageEnd: "2026-11-13",
    ...options,
  };
}
