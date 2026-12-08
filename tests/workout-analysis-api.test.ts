import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { WorkoutEvidence } from "../src/lib/workout-analysis-types";
vi.mock("server-only", () => ({}));
let db: typeof import("../src/lib/db");
let store: typeof import("../src/lib/activity-store");
let links: typeof import("../src/lib/access-links");
let coach: typeof import("../src/app/api/athletes/[id]/activities/[activityId]/analysis/route");
let athlete: typeof import("../src/app/api/athlete-access/[token]/activities/[activityId]/route");
let id: string, otherId: string, otherAthleteId: string;
const fetchMock = vi.fn();
const evidence: WorkoutEvidence = {
  version: 1,
  lapOrigin: "chronological",
  targetOrigin: "Garmin sincronizado",
  targets: [
    {
      id: "step-1",
      label: "Tiro",
      type: "work",
      lapIndex: 2,
      lapIndices:[2],
      startOffsetS: null,
      endOffsetS: null,
      paceMinSPerKm: 300,
      paceMaxSPerKm: 330,
      repetition: 1,
      source: "Garmin",
    },
  ],
  samples: [{ offsetS: 20, paceSPerKm: 310, heartRate: 155 }],
  warnings: [],
};
beforeAll(async () => {
  vi.stubEnv("TURSO_DATABASE_URL", "file::memory:");
  vi.stubEnv("GARMIN_PERSONAL_API_KEY", "");
  vi.stubEnv(
    "ENCRYPTION_SECRET",
    "synthetic-test-secret-for-workout-api-not-real",
  );
  vi.stubGlobal("fetch", fetchMock);
  db = await import("../src/lib/db");
  store = await import("../src/lib/activity-store");
  links = await import("../src/lib/access-links");
  coach =
    await import("../src/app/api/athletes/[id]/activities/[activityId]/analysis/route");
  athlete =
    await import("../src/app/api/athlete-access/[token]/activities/[activityId]/route");
  await db.ensureAthletes();
  const { defaultSchedule } = await import("../src/lib/attendance");
  const second = await db.createAthlete({
    name: "Outro atleta",
    email: "outro@example.test",
    whatsapp: "+5511999991234",
    level: "Intermediário",
    schedule: defaultSchedule(),
    raceName: "",
    raceDate: null,
    raceDistanceKm: null,
    racePace: null,
    coachNotes: "Nota privada não deve aparecer",
  });
  otherAthleteId = second.id;
  const base = {
    provider: "garmin" as const,
    providerActivityId: "100001",
    name: "Intervalado",
    sport: "running",
    startedAt: "2026-12-01T10:00:00Z",
    distanceM: 2000,
    elapsedS: 900,
    movingS: 870,
    averageHR: 150,
    maxHR: 180,
    payload: {
      workoutEvidence: evidence,
      client_secret: "private-payload-value",
    },
    laps: [
      {
        id: "l1",
        index: 1,
        distanceM: 1000,
        elapsedS: 600,
        movingS: 590,
        averageHR: 140,
        maxHR: 160,
      },
      {
        id: "l2",
        index: 2,
        distanceM: 1000,
        elapsedS: 300,
        movingS: 280,
        averageHR: 165,
        maxHR: 180,
      },
    ],
  };
  id = (await store.importActivity("guilherme", base)).activityId;
  otherId = (
    await store.importActivity(otherAthleteId, {
      ...base,
      providerActivityId: "100002",
    })
  ).activityId;
});
afterAll(() => {
  db?.database().close();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
const request = (url: string, origin?: string) =>
  new Request(`http://localhost:8890${url}`, {
    headers: origin ? { Origin: origin } : {},
  });
async function publicGet(token: string, activityId = id) {
  return athlete.GET(
    request(`/api/athlete-access/${token}/activities/${activityId}`),
    { params: Promise.resolve({ token, activityId }) },
  );
}
describe("análise automática com acesso isolado", () => {
  it("abre análise sem sessão prescrita, sem chamar Garmin e sem devolver payload privado", async () => {
    const response = await coach.GET(
      request(`/api/athletes/guilherme/activities/${id}/analysis`),
      { params: Promise.resolve({ id: "guilherme", activityId: id }) },
    );
    expect(response.status).toBe(200);
    const data = await response.json();
    expect(data.activity.laps).toHaveLength(2);
    expect(data.analysis.warmup.laps).toHaveLength(1);
    expect(data.analysis.remainder.laps).toHaveLength(1);
    expect(data.analysis.targets[0].step.label).toBe("Tiro");
    expect(data.activity.averageHR).toBe(150);
    expect(JSON.stringify(data)).not.toMatch(
      /private-payload-value|client_secret|garmin_api_key|email|whatsapp/,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("restringe FC de atividade, laps e amostras quando o link não concede saúde", async () => {
    const link = await links.createAccessLink("guilherme", ["activities"]);
    const response = await publicGet(link.token);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.activity.averageHR).toBeNull();
    expect(body.activity.maxHR).toBeNull();
    expect(
      body.activity.laps.every(
        (l: { averageHR: null; maxHR: null }) =>
          l.averageHR === null && l.maxHR === null,
      ),
    ).toBe(true);
    expect(
      body.activity.evidence.samples.every(
        (s: { heartRate: null }) => s.heartRate === null,
      ),
    ).toBe(true);
    expect(
      body.analysis.timeline.every(
        (s: { heartRate: null }) => s.heartRate === null,
      ),
    ).toBe(true);
    expect(body.analysis.warmup.averageHR).toBeNull();
    expect(body.analysis.remainder.averageHR).toBeNull();
    expect(body.analysis.targets[0].averageHR).toBeNull();
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
  });
  it("permite FC quando autorizada mas nunca dá acesso a outro atleta", async () => {
    const link = await links.createAccessLink("guilherme", [
      "activities",
      "health",
    ]);
    const body = await (await publicGet(link.token)).json();
    expect(body.activity.laps[0].averageHR).toBe(140);
    expect((await publicGet(link.token, otherId)).status).toBe(404);
    const wrong = await coach.GET(
      request(`/api/athletes/${otherAthleteId}/activities/${id}/analysis`),
      { params: Promise.resolve({ id: otherAthleteId, activityId: id }) },
    );
    expect(wrong.status).toBe(404);
  });
  it("recusa links revogados, expirados, inválidos e sem escopo de atividades", async () => {
    const revoked = await links.createAccessLink("guilherme", ["activities"]);
    await links.revokeAccessLink("guilherme", revoked.id);
    expect((await publicGet(revoked.token)).status).toBe(404);
    const expired = await links.createAccessLink("guilherme", ["activities"]);
    await db
      .database()
      .execute({
        sql: "UPDATE athlete_access_links SET expires_at='2000-01-01T00:00:00.000Z' WHERE id=?",
        args: [expired.id],
      });
    expect((await publicGet(expired.token)).status).toBe(404);
    const profile = await links.createAccessLink("guilherme", ["profile"]);
    expect((await publicGet(profile.token)).status).toBe(404);
    expect((await publicGet("invalid")).status).toBe(404);
  });
  it("não duplica espelho ao reimportar e preserva alvos quando chega somente o resumo", async () => {
    await store.importActivity("guilherme", {
      provider: "strava",
      providerActivityId: "200001",
      name: "Run",
      sport: "Run",
      startedAt: "2026-12-01T10:00:00Z",
      distanceM: 2000,
      elapsedS: 900,
    });
    await store.importActivity("guilherme", {
      provider: "strava",
      providerActivityId: "200001",
      name: "Run",
      sport: "Run",
      startedAt: "2026-12-01T10:00:00Z",
      distanceM: 2000,
      elapsedS: 900,
    });
    await store.importActivity("guilherme", {
      provider: "garmin",
      providerActivityId: "100001",
      name: "Intervalado",
      sport: "running",
      startedAt: "2026-12-01T10:00:00Z",
      distanceM: 2000,
      elapsedS: 900,
      payload: {
        workoutEvidence: {
          ...evidence,
          targets: [],
          samples: [],
          targetOrigin: null,
          lapOrigin: "aggregate",
        },
      },
    });
    const list = await store.listNormalizedActivities("guilherme");
    expect(list).toHaveLength(1);
    expect(list[0].sources).toHaveLength(2);
    expect(list[0].workoutEvidence.targets).toHaveLength(1);
    expect(list[0].laps).toHaveLength(2);
  });
  it("não confunde resumos agregados com parciais e não mistura duas fontes", async () => {
    const result = await store.importActivity("guilherme", {
      provider: "garmin",
      providerActivityId: "100003",
      name: "Outro treino",
      sport: "running",
      startedAt: "2026-11-20T10:00:00Z",
      distanceM: 3000,
      elapsedS: 900,
      payload: {
        blocks: [{ label: "INTERVAL", distance: 3000, duration: 900 }],
        workoutEvidence: { ...evidence, lapOrigin: "aggregate" },
      },
    });
    await db
      .database()
      .execute({
        sql: "INSERT INTO activity_laps(id,activity_id,provider,lap_index,distance_m,elapsed_s) VALUES('legacy-aggregate',?,'garmin',1,3000,900)",
        args: [result.activityId],
      });
    expect(
      (await store.getNormalizedActivity("guilherme", result.activityId))!.laps,
    ).toHaveLength(0);
    await store.importActivity("guilherme", {
      provider: "strava",
      providerActivityId: "200003",
      name: "Run",
      sport: "Run",
      startedAt: "2026-11-20T10:00:00Z",
      distanceM: 3000,
      elapsedS: 900,
      laps: [
        { index: 1, distanceM: 1000, elapsedS: 300 },
        { index: 2, distanceM: 2000, elapsedS: 600 },
      ],
    });
    const record = (await store.getNormalizedActivity(
      "guilherme",
      result.activityId,
    ))!;
    expect(record.lapProvider).toBe("strava");
    expect(record.laps).toHaveLength(2);
    expect(record.workoutEvidence.targets[0].lapIndex).toBeNull();
  });
  it("consulta por ID fora da página mais recente sem exigir mais sincronização", async () => {
    const batch = Array.from({ length: 205 }, (_, n) => ({
      sql: "INSERT INTO activities(id,athlete_id,dedupe_key,name,sport,started_at,source_provider,canonical_provider,created_at,updated_at) VALUES(?,'guilherme',?,'Mais recente','Run','2026-12-07T12:00:00Z','garmin','garmin',datetime('now'),datetime('now'))",
      args: [`newer-${n}`, `newer-${n}`],
    }));
    await db.database().batch(batch, "write");
    const response = await coach.GET(
      request(`/api/athletes/guilherme/activities/${id}/analysis`),
      { params: Promise.resolve({ id: "guilherme", activityId: id }) },
    );
    expect(response.status).toBe(200);
    expect((await response.json()).activity.id).toBe(id);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
