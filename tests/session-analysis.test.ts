import { describe, expect, it } from "vitest";
import {
  analyzeBlocks,
  analyzePostWorkout,
  deduplicateCandidates,
  type ActivityLap,
  type TrainingBlock,
  type WorkoutActivity,
} from "../src/lib/session-analysis";

const block = (overrides: Partial<TrainingBlock> = {}): TrainingBlock => ({
  id: "b1",
  position: 1,
  type: "work",
  targetDistanceM: 1000,
  targetDurationS: null,
  targetPaceMinSPerKm: 300,
  targetPaceMaxSPerKm: 360,
  label: "1 km",
  ...overrides,
});
const lap = (overrides: Partial<ActivityLap> = {}): ActivityLap => ({
  id: "l1",
  index: 1,
  distanceM: 1000,
  elapsedS: 360,
  movingS: 360,
  pausedS: 0,
  averageHR: 150,
  maxHR: 160,
  averageCadence: 170,
  averagePower: 250,
  elevationGainM: 10,
  startedAt: null,
  ...overrides,
});
const activity = (
  overrides: Partial<WorkoutActivity> = {},
): WorkoutActivity => ({
  id: "a",
  kind: "run",
  distanceM: 1000,
  elapsedS: 400,
  movingS: 360,
  averageHR: 150,
  maxHR: 170,
  elevationGainM: 10,
  laps: [lap()],
  ...overrides,
});

describe("analyzeBlocks", () => {
  it("retorna estruturas vazias e compliance nulo sem dados", () => {
    expect(analyzeBlocks([], [])).toEqual({
      matched: [],
      graph: [],
      withinTargetSeconds: 0,
      targetCompliancePercentage: null,
    });
  });
  it("converte segundos/km para minutos/km, classifica os limites inclusivos e ordena por posição", () => {
    const result = analyzeBlocks(
      [
        block({
          id: "two",
          position: 2,
          targetPaceMinSPerKm: 300,
          targetPaceMaxSPerKm: 360,
        }),
        block({ id: "one", position: 1 }),
      ],
      [
        lap({ id: "exact", index: 2, movingS: 300 }),
        lap({ id: "edge", index: 1, movingS: 360 }),
      ],
    );
    expect(result.matched.map((item) => item.status)).toEqual([
      "within",
      "within",
    ]);
    expect(result.graph[0]).toMatchObject({
      paceMinTarget: 5,
      paceMaxTarget: 6,
      targetRange: [5, 6],
      realPace: 6,
      seconds: 360,
    });
    expect(result.targetCompliancePercentage).toBe(100);
  });
  it("classifica paces abaixo/acima, prefere moving e exclui descanso da compliance", () => {
    const result = analyzeBlocks(
      [
        block(),
        block({ id: "rest", position: 2, type: "rest" }),
        block({ id: "fast", position: 3 }),
      ],
      [
        lap({ movingS: null, elapsedS: 280 }),
        lap({ index: 2, movingS: 60 }),
        lap({ id: "slow", index: 3, movingS: 400 }),
      ],
    );
    expect(result.matched.map((item) => item.status)).toEqual([
      "below",
      "rest",
      "above",
    ]);
    expect(result.withinTargetSeconds).toBe(0);
    expect(result.targetCompliancePercentage).toBe(0);
  });
  it("mantém métricas ausentes sem classificação artificial", () => {
    const result = analyzeBlocks(
      [block({ targetPaceMinSPerKm: null, targetPaceMaxSPerKm: null })],
      [lap({ distanceM: null })],
    );
    expect(result.matched[0]).toMatchObject({
      distanceM: null,
      paceMinPerKm: null,
      status: "missing",
    });
    expect(result.targetCompliancePercentage).toBeNull();
  });
});

describe("analyzePostWorkout", () => {
  it("soma pausas de laps, conta paradas e expõe séries opcionais", () => {
    const result = analyzePostWorkout(
      activity({
        laps: [
          lap({ pausedS: 5 }),
          lap({
            id: "2",
            index: 2,
            pausedS: 0,
            averageHR: null,
            averageCadence: null,
            averagePower: null,
            elevationGainM: null,
          }),
        ],
      }),
    );
    expect(result).toMatchObject({
      stoppedTotalS: 5,
      stopCount: 1,
      distanceM: 1000,
    });
    expect(result.heartRateSeries[1].average).toBeNull();
    expect(result.powerSeries[1].value).toBeNull();
  });
  it("usa elapsed menos moving se não há laps e preserva ausência de tempo moving", () => {
    expect(
      analyzePostWorkout(activity({ laps: [], movingS: 350 })).stoppedTotalS,
    ).toBe(50);
    expect(
      analyzePostWorkout(activity({ laps: [], movingS: null })).stoppedTotalS,
    ).toBeNull();
    expect(
      analyzePostWorkout(activity({ laps: [], movingS: 350 })).stopCount,
    ).toBeNull();
    expect(
      analyzePostWorkout(
        activity({ laps: [], movingS: null, pauseCount: 3, pausedS: 65 }),
      ),
    ).toMatchObject({ stopCount: 3, stoppedTotalS: 65 });
  });
});

describe("deduplicateCandidates", () => {
  const a = {
    id: "garmin-1",
    provider: "Garmin",
    athleteId: "athlete",
    kind: "trail_running",
    startedAt: "2026-01-01T10:00:00Z",
    distanceM: 10000,
    elapsedS: 3600,
  };
  it("reconhece espelho entre fornecedores do mesmo atleta com esporte equivalente", () => {
    expect(
      deduplicateCandidates(a, {
        ...a,
        id: "strava-1",
        provider: "Strava",
        kind: "Run",
        distanceM: 10050,
        elapsedS: 3700,
      }).isMirror,
    ).toBe(true);
  });
  it("aceita exatamente tolerâncias e rejeita além delas, outro atleta ou modalidade", () => {
    expect(
      deduplicateCandidates(a, {
        ...a,
        id: "b",
        provider: "Strava",
        startedAt: "2026-01-01T10:02:00Z",
        distanceM: 10100,
        elapsedS: 3720,
      }).isMirror,
    ).toBe(true);
    expect(
      deduplicateCandidates(a, {
        ...a,
        id: "b",
        provider: "Strava",
        distanceM: 10102,
      }).isMirror,
    ).toBe(false);
    expect(
      deduplicateCandidates(a, {
        ...a,
        id: "b",
        provider: "Strava",
        athleteId: "other",
      }).isMirror,
    ).toBe(false);
    expect(
      deduplicateCandidates(a, {
        ...a,
        id: "b",
        provider: "Strava",
        kind: "cycling",
      }).isMirror,
    ).toBe(false);
  });
});
