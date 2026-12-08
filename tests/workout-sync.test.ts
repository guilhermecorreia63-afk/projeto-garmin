import { beforeEach, describe, expect, it, vi } from "vitest";
import { emptyWorkoutEvidence } from "../src/lib/workout-evidence";
import { Encoder, Profile } from "@garmin/fitsdk";
import { zipSync } from "fflate";
vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({
  database: vi.fn(),
  execute: vi.fn(),
  readLastAttempt: vi.fn(),
  recordAttempt: vi.fn(),
  getAthleteApiKey: vi.fn(),
  getNormalizedActivity: vi.fn(),
  replaceActivityLaps: vi.fn(),
  saveActivityEvidence: vi.fn(),
  createGarminClient: vi.fn(),
  get: vi.fn(),
}));
vi.mock("../src/lib/db", () => ({
  database: mocks.database,
  readLastAttempt: mocks.readLastAttempt,
  recordAttempt: mocks.recordAttempt,
}));
vi.mock("../src/lib/athletes", () => ({
  getAthleteApiKey: mocks.getAthleteApiKey,
}));
vi.mock("../src/lib/activity-store", () => ({
  getNormalizedActivity: mocks.getNormalizedActivity,
  replaceActivityLaps: mocks.replaceActivityLaps,
  saveActivityEvidence: mocks.saveActivityEvidence,
}));
vi.mock("../src/lib/garmin/client", async (original) => ({
  ...(await original<typeof import("../src/lib/garmin/client")>()),
  createGarminClient: mocks.createGarminClient,
}));
import { refreshGarminWorkout } from "../src/lib/garmin/workout-sync";
import { GarminError } from "../src/lib/garmin/client";
beforeEach(() => {
  vi.clearAllMocks();
  mocks.database.mockReturnValue({ execute: mocks.execute });
  mocks.readLastAttempt.mockResolvedValue(0);
  mocks.getAthleteApiKey.mockResolvedValue("synthetic-private-key");
  mocks.createGarminClient.mockReturnValue({ get: mocks.get });
  mocks.getNormalizedActivity.mockResolvedValue({
    id: "activity",
    sources: [{ provider: "garmin", id: "123" }],
    laps: [],
    workoutEvidence: emptyWorkoutEvidence(),
  });
  mocks.execute.mockResolvedValue({ rows: [{ source_json: "{}" }] });
  mocks.get.mockImplementation(async (path: string) =>
    path.endsWith("/workouts")
      ? [
          {
            steps: [
              {
                stepIndex: 0,
                intensity: "ACTIVE",
                targetType: "SPEED",
                targetValue: 0,
                targetValueLow: 3,
                targetValueHigh: 4,
              },
            ],
          },
        ]
      : {
          splitSummaries: [
            { splitType: "INTERVAL", distance: 1000, duration: 300 },
          ],
        },
  );
});
describe("atualização segura de referências Garmin", () => {
  it("importa o original automaticamente e junta dois auto-laps ao passo gravado no relógio", async () => {
    const start = new Date("2026-12-01T10:00:00Z");
    const encoder = new Encoder();
    encoder.onMesg(Profile.MesgNum.FILE_ID, {
      type: "activity",
      manufacturer: "development",
      timeCreated: start,
    } as never);
    encoder.onMesg(Profile.MesgNum.WORKOUT_STEP, {
      messageIndex: 0,
      durationType: "time",
      durationValue: 300000,
      targetType: "speed",
      targetValue: 0,
      customTargetValueLow: 3000,
      customTargetValueHigh: 3500,
      intensity: "active",
    } as never);
    for (let index = 0; index < 2; index++)
      encoder.onMesg(Profile.MesgNum.LAP, {
        messageIndex: index,
        startTime: new Date(start.getTime() + index * 150000),
        timestamp: new Date(start.getTime() + (index + 1) * 150000),
        totalDistance: 500,
        totalElapsedTime: 150,
        totalTimerTime: 150,
        wktStepIndex: 0,
        avgHeartRate: 150 + index,
      } as never);
    encoder.onMesg(Profile.MesgNum.RECORD, {
      timestamp: start,
      speed: 3.33,
      heartRate: 150,
    } as never);
    mocks.getNormalizedActivity.mockResolvedValue({
      id: "activity",
      startedAt: start.toISOString(),
      sources: [{ provider: "garmin", id: "123" }],
      laps: [],
      workoutEvidence: emptyWorkoutEvidence(),
    });
    const download = vi
      .fn()
      .mockResolvedValue(zipSync({ "activity.fit": encoder.close() }));
    const result = await refreshGarminWorkout(
      "guilherme",
      "activity",
      mocks.get,
      download,
    );
    expect(download).toHaveBeenCalledWith("123");
    expect(result).toMatchObject({
      lapCount: 2,
      targetSteps: 1,
      sampleCount: 1,
    });
    const evidence = mocks.saveActivityEvidence.mock.calls[0][3];
    expect(evidence.lapOrigin).toBe("chronological");
    expect(evidence.targetOrigin).toContain("gravado no relógio");
    expect(evidence.targets[0].lapIndices).toEqual([1, 2]);
    expect(evidence.targets[0].paceMinSPerKm).toBeCloseTo(1000 / 3.5);
    expect(
      mocks.replaceActivityLaps.mock.calls[0][3].map(
        (lap: { workoutStepIndex: number }) => lap.workoutStepIndex,
      ),
    ).toEqual([0, 0]);
  });
  it("mantém alvos que já vieram na atividade mesmo sem workout separado", async () => {
    mocks.get.mockImplementation(async (path: string) =>
      path.endsWith("/workouts")
        ? []
        : {
            steps: [
              {
                stepIndex: 0,
                intensity: "ACTIVE",
                targetType: "SPEED",
                targetValue: 0,
                targetValueLow: 3,
                targetValueHigh: 4,
              },
            ],
          },
    );
    const result = await refreshGarminWorkout("guilherme", "activity");
    expect(result.targetSteps).toBe(1);
    expect(mocks.saveActivityEvidence.mock.calls[0][3].targets).toHaveLength(1);
  });
  it("usa somente endpoints oficiais com cache e grava referência normalizada sem falso lap", async () => {
    const result = await refreshGarminWorkout("guilherme", "activity");
    expect(result).toMatchObject({
      ok: true,
      cached: false,
      targetSteps: 1,
      lapCount: 0,
    });
    expect(mocks.get.mock.calls.map(([path]) => path)).toEqual([
      "/activity-service/activity/123",
      "/activity-service/activity/123/workouts",
      "/activity-service/activity/123/details",
    ]);
    expect(mocks.replaceActivityLaps).not.toHaveBeenCalled();
    const evidence = mocks.saveActivityEvidence.mock.calls[0][3];
    expect(evidence.lapOrigin).toBe("aggregate");
    expect(evidence.targets[0].paceMinSPerKm).toBe(250);
    expect(JSON.stringify(result)).not.toContain("synthetic-private-key");
  });
  it("cache não consulta a credencial nem a API e permanece escopado ao aluno e atividade", async () => {
    mocks.readLastAttempt.mockResolvedValue(Date.now());
    await expect(
      refreshGarminWorkout("athlete-b", "activity"),
    ).resolves.toMatchObject({ cached: true });
    expect(mocks.getAthleteApiKey).not.toHaveBeenCalled();
    expect(mocks.get).not.toHaveBeenCalled();
    expect(mocks.readLastAttempt).toHaveBeenCalledWith(
      "workout-execution-v3:athlete-b:activity",
    );
  });
  it("preserva parciais cronológicas anteriores quando recebe apenas um resumo agregado", async () => {
    const previous = {
      ...emptyWorkoutEvidence("chronological"),
      samples: [{ offsetS: 1, paceSPerKm: 300, heartRate: 150 }],
    };
    mocks.execute.mockResolvedValue({
      rows: [{ source_json: JSON.stringify({ workoutEvidence: previous }) }],
    });
    await refreshGarminWorkout("guilherme", "activity");
    expect(mocks.saveActivityEvidence.mock.calls[0][3]).toMatchObject({
      lapOrigin: "chronological",
      samples: previous.samples,
    });
    expect(mocks.replaceActivityLaps).not.toHaveBeenCalled();
  });
  it("não altera evidência ou laps quando Garmin recusa por limite/permissão", async () => {
    mocks.get.mockRejectedValue(new GarminError(429, "Limite Garmin"));
    await expect(
      refreshGarminWorkout("guilherme", "activity"),
    ).rejects.toMatchObject({ status: 429 });
    expect(mocks.saveActivityEvidence).not.toHaveBeenCalled();
    expect(mocks.replaceActivityLaps).not.toHaveBeenCalled();
  });
  it("recusa outro proprietário e origem que não tenha identificador Garmin válido", async () => {
    mocks.getNormalizedActivity.mockResolvedValueOnce(null);
    await expect(
      refreshGarminWorkout("other", "activity"),
    ).rejects.toMatchObject({ status: 404 });
    mocks.getNormalizedActivity.mockResolvedValueOnce({
      sources: [{ provider: "strava", id: "123" }],
    });
    await expect(
      refreshGarminWorkout("guilherme", "activity"),
    ).rejects.toMatchObject({ status: 400 });
    expect(mocks.get).not.toHaveBeenCalled();
  });
});
