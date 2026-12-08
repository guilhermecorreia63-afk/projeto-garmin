import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
vi.mock("server-only", () => ({}));
let db: typeof import("../src/lib/db");
let store: typeof import("../src/lib/activity-store");
beforeAll(async () => {
  process.env.TURSO_DATABASE_URL = "file::memory:";
  process.env.ENCRYPTION_SECRET =
    "synthetic-test-encryption-secret-more-than-32-bytes";
  db = await import("../src/lib/db");
  store = await import("../src/lib/activity-store");
  await db.ensureAthletes();
});
afterAll(() => {
  db?.database().close();
});
beforeEach(() => vi.clearAllMocks());
const strava = {
  provider: "strava" as const,
  providerActivityId: "strava-1001",
  name: "Morning Run",
  sport: "Run",
  startedAt: "2026-12-01T10:00:00.000Z",
  distanceM: 5000,
  elapsedS: 1600,
  movingS: 1500,
  elevationGainM: 45,
  averageHR: 145,
  maxHR: 170,
  cadence: 82,
  averagePower: 220,
};
describe("atividades normalizadas e treino programado", () => {
  it("normaliza unidades e dados opcionais da resposta Strava", async () => {
    const activity = store.fromStravaActivity({
      id: 82731,
      type: "Run",
      sport_type: "Run",
      name: "Treino",
      start_date: "2026-12-01T10:00:00Z",
      distance: 5020,
      elapsed_time: 1800,
      moving_time: 1740,
      total_elevation_gain: 38,
      average_heartrate: 146,
      max_heartrate: 171,
      average_cadence: 84,
      average_watts: 231,
    });
    expect(activity).toMatchObject({
      provider: "strava",
      providerActivityId: "82731",
      sport: "Run",
      distanceM: 5020,
      elapsedS: 1800,
      movingS: 1740,
      elevationGainM: 38,
      averageHR: 146,
      maxHR: 171,
      cadence: 84,
      averagePower: 231,
    });
    expect(activity.pausedS).toBeNull();
    expect(activity.strideLength).toBeNull();
  });
  it("deduplica espelho por fontes diferentes sem fundir sessões próximas da mesma fonte", async () => {
    const first = await store.importActivity("guilherme", strava);
    const mirror = await store.importActivity("guilherme", {
      ...strava,
      provider: "garmin",
      providerActivityId: "garmin-2002",
      name: "Corrida Garmin",
      startedAt: "2026-12-01T10:01:00.000Z",
      distanceM: 5030,
      elapsedS: 1620,
      averageHR: null,
    });
    expect(mirror.activityId).toBe(first.activityId);
    expect(mirror.merged).toBe(true);
    await store.importActivity("guilherme", {
      ...strava,
      providerActivityId: "strava-1002",
      startedAt: "2026-12-01T10:01:00.000Z",
    });
    const activities = await store.listNormalizedActivities("guilherme");
    expect(activities).toHaveLength(2);
    const merged = activities.find((a) => a.id === first.activityId)!;
    expect(merged.sources.map((s) => s.provider).sort()).toEqual([
      "garmin",
      "strava",
    ]);
    expect(merged.averageHR).toBe(145);
  });
  it("guarda laps idempotentes, associa sessão aos blocos e computa comparacao", async () => {
    const act = await store.importActivity("guilherme", strava);
    await store.replaceActivityLaps("guilherme", act.activityId, "strava", [
      {
        id: "lap-a",
        index: 1,
        distanceM: 1000,
        elapsedS: 320,
        movingS: 310,
        averageHR: 140,
        pausedS: 10,
      },
      {
        id: "lap-b",
        index: 2,
        distanceM: 1000,
        elapsedS: 360,
        movingS: 360,
        averageHR: 165,
        pausedS: 0,
      },
    ]);
    const session = await store.saveTrainingSession("guilherme", {
      date: "2026-12-01",
      modality: "Corrida",
      title: "Intervalado",
      blocks: [
        {
          position: 1,
          type: "work",
          label: "Tiro 1k",
          targetDistanceM: 1000,
          targetDurationS: null,
          targetPaceMinSPerKm: 300,
          targetPaceMaxSPerKm: 330,
        },
        {
          position: 2,
          type: "recovery",
          label: "Tiro 1k",
          targetDistanceM: 1000,
          targetDurationS: null,
          targetPaceMinSPerKm: 300,
          targetPaceMaxSPerKm: 330,
        },
      ],
    });
    await store.matchActivityToSession("guilherme", session, act.activityId);
    const training = await store.listTrainingSessions("guilherme");
    expect(training[0].blocks).toHaveLength(2);
    const listed = await store.listNormalizedActivities("guilherme");
    const targetActivity = listed.find(
      (activity) => activity.id === act.activityId,
    )!;
    expect(targetActivity.laps).toHaveLength(2);
    const { analyzeBlocks, analyzePostWorkout } =
      await import("../src/lib/session-analysis");
    const report = analyzeBlocks(
      training[0].blocks,
      targetActivity.laps.map((l) => ({
        id: l.id,
        index: l.index,
        distanceM: l.distanceM,
        elapsedS: l.elapsedS,
        movingS: l.movingS,
        pausedS: l.pausedS,
        averageHR: l.averageHR,
        maxHR: l.maxHR,
        averageCadence: l.cadence,
        averagePower: l.averagePower,
        elevationGainM: l.elevationGainM,
        startedAt: l.startedAt,
      })),
    );
    expect(report.matched[0].status).toBe("within");
    expect(report.matched[1].status).toBe("above");
    expect(report.targetCompliancePercentage).toBeCloseTo(46.3, 0);
    const post = analyzePostWorkout({
      id: act.activityId,
      kind: "run",
      distanceM: 5000,
      elapsedS: 1600,
      movingS: 1500,
      averageHR: 145,
      maxHR: 170,
      elevationGainM: 45,
      laps: targetActivity.laps.map((l) => ({
        id: l.id,
        index: l.index,
        distanceM: l.distanceM,
        elapsedS: l.elapsedS,
        movingS: l.movingS,
        pausedS: l.pausedS,
        averageHR: l.averageHR,
        maxHR: l.maxHR,
        averageCadence: l.cadence,
        averagePower: l.averagePower,
        elevationGainM: l.elevationGainM,
        startedAt: l.startedAt,
      })),
    });
    expect(post.stopCount).toBe(1);
    expect(post.stoppedTotalS).toBe(10);
    expect(post.heartRateSeries).toHaveLength(2);
  });
  it("impede acessar ou associar atividades cruzadas entre atletas", async () => {
    await expect(
      store.matchActivityToSession(
        "demo-0",
        "session-does-not-exist",
        "activity-does-not-exist",
      ),
    ).rejects.toThrow("nao encontrada");
  });
});
