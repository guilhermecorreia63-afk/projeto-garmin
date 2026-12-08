import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { defaultSchedule } from "../src/lib/attendance";
import type { AthleteInput } from "../src/lib/management-types";
vi.mock("server-only", () => ({}));
let db: typeof import("../src/lib/db"),
  store: typeof import("../src/lib/activity-store"),
  route: typeof import("../src/app/api/athletes/[id]/goals/route"),
  itemRoute: typeof import("../src/app/api/athletes/[id]/goals/[goalId]/route"),
  leaderboard: typeof import("../src/app/api/goals/leaderboard/route"),
  access: typeof import("../src/lib/access-links");
let athleteId: string;
let otherAthleteId: string;
const req = (path: string, method = "GET", body?: unknown) =>
  new Request(`http://localhost:8890${path}`, {
    method,
    headers: body === undefined ? {} : { "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const context = (id: string) => ({ params: Promise.resolve({ id }) });
const athleteInput: AthleteInput = {
  name: "Atleta Metas",
  email: "goals@example.test",
  whatsapp: "+5511999991234",
  level: "Iniciante",
  schedule: defaultSchedule("2026-01-01"),
  raceName: "",
  raceDate: null,
  raceDistanceKm: null,
  racePace: null,
  coachNotes: "Consulta privada deve ficar protegida",
};
beforeAll(async () => {
  vi.stubEnv("TURSO_DATABASE_URL", "file::memory:");
  vi.stubEnv(
    "ENCRYPTION_SECRET",
    "synthetic-encryption-secret-for-goal-api-tests",
  );
  vi.stubEnv("GARMIN_PERSONAL_API_KEY", "");
  db = await import("../src/lib/db");
  store = await import("../src/lib/activity-store");
  route = await import("../src/app/api/athletes/[id]/goals/route");
  itemRoute = await import("../src/app/api/athletes/[id]/goals/[goalId]/route");
  leaderboard = await import("../src/app/api/goals/leaderboard/route");
  access = await import("../src/lib/access-links");
  await db.ensureAthletes();
  athleteId = (await db.createAthlete(athleteInput)).id;
  otherAthleteId = (
    await db.createAthlete({
      ...athleteInput,
      name: "Segundo Atleta",
      email: "second@example.test",
    })
  ).id;
  await store.importActivity(athleteId, {
    provider: "garmin",
    providerActivityId: "run-1",
    name: "Corrida",
    sport: "running",
    startedAt: "2026-12-02T12:00:00Z",
    distanceM: 10000,
    elapsedS: 3000,
    movingS: 2900,
  });
  await store.importActivity(athleteId, {
    provider: "strava",
    providerActivityId: "mirror-1",
    name: "Run mirror",
    sport: "Run",
    startedAt: "2026-12-02T12:00:30Z",
    distanceM: 10020,
    elapsedS: 3010,
    movingS: 2900,
  });
  await store.importActivity(athleteId, {
    provider: "garmin",
    providerActivityId: "strength-1",
    name: "Força",
    sport: "strength_training",
    startedAt: "2026-12-02T13:00:00Z",
    distanceM: 1000,
    elapsedS: 3000,
    movingS: 2900,
  });
});
afterAll(() => {
  db?.database().close();
  vi.unstubAllEnvs();
});
describe("API de metas com atividades normalizadas", () => {
  it("cria desafio de km com frequência padrão 4 e acumula atividade deduplicada", async () => {
    const response = await route.POST(
      req(`/api/athletes/${athleteId}/goals`, "POST", {
        title: "200 km",
        goalType: "distance",
        startDate: "2026-12-01",
        endDate: "2026-12-31",
        targetDistanceKm: 200,
        targetSessionsPerWeek: 4,
        raceName: null,
        raceDate: null,
        raceDistanceKm: null,
        targetPaceSPerKm: null,
      }),
      context(athleteId),
    );
    expect(response.status).toBe(201);
    const data = await route.GET(
      req(`/api/athletes/${athleteId}/goals`),
      context(athleteId),
    );
    const goal = (await data.json()).goals[0];
    expect(goal.goal.targetSessionsPerWeek).toBe(4);
    expect(goal.actualDistanceM).toBe(10000);
    expect(goal.actualSessions).toBe(1);
    expect(goal.goal.targetDistanceM).toBe(200000);
  });
  it("valida período, distância e campos específicos da prova", async () => {
    for (const body of [
      {
        title: "Falha",
        goalType: "distance",
        startDate: "2026-12-31",
        endDate: "2026-12-01",
        targetDistanceKm: 10,
        targetSessionsPerWeek: 4,
        raceName: null,
        raceDate: null,
        raceDistanceKm: null,
        targetPaceSPerKm: null,
      },
      {
        title: "Sem alvo",
        goalType: "distance",
        startDate: "2026-12-01",
        endDate: "2026-12-31",
        targetDistanceKm: null,
        targetSessionsPerWeek: 4,
        raceName: null,
        raceDate: null,
        raceDistanceKm: null,
        targetPaceSPerKm: null,
      },
      {
        title: "Prova sem data",
        goalType: "race",
        startDate: "2026-12-01",
        endDate: "2026-12-31",
        targetDistanceKm: null,
        targetSessionsPerWeek: 4,
        raceName: "",
        raceDate: null,
        raceDistanceKm: null,
        targetPaceSPerKm: null,
      },
    ])
      expect(
        (
          await route.POST(
            req(`/api/athletes/${athleteId}/goals`, "POST", body),
            context(athleteId),
          )
        ).status,
      ).toBe(400);
  });
  it("edita e arquiva apenas meta pertencente ao atleta", async () => {
    const create = await route.POST(
      req(`/api/athletes/${athleteId}/goals`, "POST", {
        title: "Meta de frequência",
        goalType: "frequency",
        startDate: "2026-12-01",
        endDate: "2026-12-31",
        targetDistanceKm: null,
        targetSessionsPerWeek: 3,
        raceName: null,
        raceDate: null,
        raceDistanceKm: null,
        targetPaceSPerKm: null,
      }),
      context(athleteId),
    );
    const goal = (await create.json()).goal.goal;
    const updated = await itemRoute.PUT(
      req(`/api/athletes/${athleteId}/goals/${goal.id}`, "PUT", {
        title: "Frequência atualizada",
        goalType: "frequency",
        startDate: "2026-12-01",
        endDate: "2026-12-31",
        targetDistanceKm: null,
        targetSessionsPerWeek: 2,
        raceName: null,
        raceDate: null,
        raceDistanceKm: null,
        targetPaceSPerKm: null,
      }),
      { params: Promise.resolve({ id: athleteId, goalId: goal.id }) },
    );
    expect((await updated.json()).goal.goal.targetSessionsPerWeek).toBe(2);
    expect(
      (
        await itemRoute.DELETE(
          req(`/api/athletes/${athleteId}/goals/${goal.id}`, "DELETE"),
          { params: Promise.resolve({ id: athleteId, goalId: goal.id }) },
        )
      ).status,
    ).toBe(200);
    const listed = (
      await (
        await route.GET(
          req(`/api/athletes/${athleteId}/goals`),
          context(athleteId),
        )
      ).json()
    ).goals;
    expect(listed.find((x: any) => x.goal.id === goal.id).goal.status).toBe(
      "archived",
    );
    expect(
      (
        await itemRoute.DELETE(
          req(`/api/athletes/guilherme/goals/${goal.id}`, "DELETE"),
          { params: Promise.resolve({ id: "guilherme", goalId: goal.id }) },
        )
      ).status,
    ).toBe(404);
  });
  it("expõe somente desafios ativos e sem anotações por link com escopo goals", async () => {
    await route.POST(
      req(`/api/athletes/${athleteId}/goals`, "POST", {
        title: "Prova dez quilômetros",
        goalType: "race",
        startDate: "2026-12-01",
        endDate: "2027-03-15",
        targetDistanceKm: null,
        targetSessionsPerWeek: 4,
        raceName: "Meia teste",
        raceDate: "2027-03-15",
        raceDistanceKm: 21.1,
        targetPaceSPerKm: 330,
      }),
      context(athleteId),
    );
    const link = await access.createAccessLink(athleteId, ["profile", "goals"]);
    const view = await access.athleteView(link.token);
    expect(view).not.toBeNull();
    if (!view) throw new Error("link válido não retornou a visão do atleta");
    expect(view.goals.length).toBeGreaterThan(0);
    expect(JSON.stringify(view)).not.toContain("Consulta privada");
    expect(JSON.stringify(view)).not.toContain("email");
    const noScope = await access.createAccessLink(athleteId, ["profile"]);
    const privateView = await access.athleteView(noScope.token);
    expect(privateView).not.toBeNull();
    expect(privateView?.goals).toEqual([]);
  });
  it("protege rotas mutáveis contra origem externa e perfis simulados", async () => {
    const external = new Request(
      `http://localhost:8890/api/athletes/${athleteId}/goals`,
      {
        method: "POST",
        headers: {
          origin: "https://evil.example",
          "content-type": "application/json",
        },
        body: JSON.stringify({}),
      },
    );
    expect((await route.POST(external, context(athleteId))).status).toBe(403);
    expect(
      (
        await route.POST(
          req("/api/athletes/demo-0/goals", "POST", {
            title: "demo",
            goalType: "frequency",
            startDate: "2026-12-01",
            endDate: "2026-12-31",
            targetDistanceKm: null,
            targetSessionsPerWeek: 4,
            raceName: null,
            raceDate: null,
            raceDistanceKm: null,
            targetPaceSPerKm: null,
          }),
          context("demo-0"),
        )
      ).status,
    ).toBe(400);
  });
  it("ranking agrupa apenas metas equivalentes e ordena pelo progresso real", async () => {
    const body = {
      title: "Equipe 200 km",
      goalType: "distance",
      startDate: "2026-12-01",
      endDate: "2026-12-31",
      targetDistanceKm: 200,
      targetSessionsPerWeek: 4,
      raceName: null,
      raceDate: null,
      raceDistanceKm: null,
      targetPaceSPerKm: null,
    };
    await route.POST(
      req(`/api/athletes/${athleteId}/goals`, "POST", body),
      context(athleteId),
    );
    await route.POST(
      req(`/api/athletes/${otherAthleteId}/goals`, "POST", body),
      context(otherAthleteId),
    );
    await route.POST(
      req(`/api/athletes/${otherAthleteId}/goals`, "POST", {
        ...body,
        title: "Outra meta",
        targetDistanceKm: 100,
      }),
      context(otherAthleteId),
    );
    const response = await leaderboard.GET(req("/api/goals/leaderboard"));
    expect(response.status).toBe(200);
    const groups = (await response.json()).leaderboard;
    const team = groups.find((item: any) => item.title === "Equipe 200 km");
    expect(team.entries).toHaveLength(2);
    expect(team.entries[0].athleteId).toBe(athleteId);
    expect(team.entries[0].progressPercent).toBeGreaterThan(
      team.entries[1].progressPercent,
    );
    expect(
      groups.find((item: any) => item.title === "Outra meta").entries,
    ).toHaveLength(1);
  });
});
