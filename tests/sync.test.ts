import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { garminActivity } from "./fixtures";
vi.mock("server-only", () => ({}));
const db = vi.hoisted(() => ({
  acquireSyncLock: vi.fn(),
  readLastAttempt: vi.fn(),
  readSnapshot: vi.fn(),
  recordAttempt: vi.fn(),
  releaseSyncLock: vi.fn(),
  saveSnapshot: vi.fn(),
}));
const client = vi.hoisted(() => ({
  createGarminClient: vi.fn(),
  garminGet: vi.fn(),
}));
const activityStore = vi.hoisted(() => ({
  importGarminActivity: vi
    .fn()
    .mockResolvedValue({ activityId: "normalized-activity", merged: false }),
}));
vi.mock("../src/lib/activity-store", () => activityStore);
vi.mock("../src/lib/garmin/workout-sync", () => ({
  refreshGarminWorkout: vi.fn().mockResolvedValue({
    ok: true,
    cached: false,
    targetSteps: 0,
    lapCount: 0,
  }),
}));
const athletes = vi.hoisted(() => ({
  ensureAthletes: vi.fn(),
  getAthlete: vi.fn(),
  getAthleteApiKey: vi.fn(),
  savePhysiologicalAlerts: vi.fn(),
}));
vi.mock("../src/lib/athletes", () => athletes);
vi.mock("../src/lib/db", () => db);
vi.mock("../src/lib/garmin/client", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("../src/lib/garmin/client")>();
  return { ...original, ...client };
});
import { synchronize } from "../src/lib/garmin/sync";
import { GarminError } from "../src/lib/garmin/client";

beforeEach(() => {
  vi.clearAllMocks();
  client.createGarminClient.mockReturnValue({ get: client.garminGet });
  athletes.getAthlete.mockResolvedValue({
    profile: { id: "guilherme", demo: false },
  });
  athletes.getAthleteApiKey.mockResolvedValue("synthetic-personal-key");
  db.acquireSyncLock.mockResolvedValue(true);
  db.readLastAttempt.mockResolvedValue(0);
  db.readSnapshot.mockResolvedValue({
    athlete: {
      id: "guilherme",
      name: "Guilherme",
      profile: "Laboratorio",
      demo: false,
      activities: [],
      health: [],
    },
    lastSync: null,
    errors: [],
    coverageStart: null,
    coverageEnd: null,
  });
  client.garminGet.mockImplementation(async (path: string) => {
    if (path.startsWith("/activitylist-service/")) return [garminActivity()];
    const date = new URL(`https://example.test${path}`).searchParams.get(
      path.includes("usersummary") ? "calendarDate" : "date",
    );
    return path.includes("usersummary")
      ? { calendarDate: date, restingHeartRate: 52 }
      : { calendarDate: date, sleepTimeSeconds: 25200 };
  });
});
afterEach(() => vi.useRealTimers());
describe("sincronizacao com cache e persistencia", () => {
  it("sem chave retorna instrucao antes de abrir lock ou consultar Garmin", async () => {
    athletes.getAthleteApiKey.mockResolvedValue(null);
    await expect(synchronize()).rejects.toThrow("Cadastre a chave Garmin");
    expect(db.acquireSyncLock).not.toHaveBeenCalled();
    expect(client.garminGet).not.toHaveBeenCalled();
  });
  it("impede concorrencia e respeita cooldown persistido sem consultar API", async () => {
    db.acquireSyncLock.mockResolvedValueOnce(false);
    await expect(synchronize()).rejects.toMatchObject({ status: 409 });
    db.readLastAttempt.mockResolvedValue(Date.now());
    await expect(synchronize()).rejects.toMatchObject({ status: 429 });
    expect(client.garminGet).not.toHaveBeenCalled();
    expect(db.releaseSyncLock).toHaveBeenCalledTimes(1);
  });
  it("normaliza e salva atividades e quatorze dias de saude sem endpoints proibidos", async () => {
    const result = await synchronize();
    expect(result).toMatchObject({
      ok: true,
      activities: 1,
      healthDays: 14,
      warnings: [],
    });
    expect(db.saveSnapshot).toHaveBeenCalledTimes(1);
    const saved = db.saveSnapshot.mock.calls[0][0];
    expect(saved.athlete.activities[0].start).toBe("2026-11-13T12:00:00.000Z");
    expect(saved.coverageStart).not.toBeNull();
    expect(saved.athlete.health).toHaveLength(14);
    expect(JSON.stringify(saved)).not.toMatch(
      /access_token|Authorization|ApiKey/,
    );
    expect(
      client.garminGet.mock.calls.every(
        ([path]) => !/wellnessactivity|body-battery/.test(path),
      ),
    ).toBe(true);
    expect(db.releaseSyncLock).toHaveBeenCalledTimes(1);
  });
  it("preserva cache ao falhar parsing e identifica categoria sem registrar payload privado", async () => {
    const previous = await db.readSnapshot("guilherme");
    previous.athlete.activities = [
      garminActivity({ activityId: "preserved-activity" }),
    ];
    db.readSnapshot.mockResolvedValueOnce(previous);
    client.garminGet.mockImplementation(async (path: string) =>
      path.startsWith("/activitylist-service/")
        ? [
            {
              activityId: 2,
              startTimeGMT: "invalid-date",
              activityType: { typeKey: "running" },
            },
          ]
        : path.includes("usersummary")
          ? { restingHeartRate: 50 }
          : { sleepTimeSeconds: 25000 },
    );
    const result = await synchronize();
    expect(result.warnings).toContain(
      "Atividades Garmin não atualizadas (dados de atividade inválidos); histórico anterior preservado.",
    );
    expect(db.saveSnapshot.mock.calls.at(-1)?.[0].athlete.activities).toEqual(
      previous.athlete.activities,
    );
    expect(JSON.stringify(result)).not.toMatch(/invalid-date|activityId/);
  });
  it("nao substitui cache em falha de autorizacao ou rate limit", async () => {
    client.garminGet.mockRejectedValue(
      new GarminError(429, "Limite Garmin atingido"),
    );
    await expect(synchronize()).rejects.toMatchObject({ status: 429 });
    expect(db.saveSnapshot).not.toHaveBeenCalled();
    expect(db.releaseSyncLock).toHaveBeenCalledTimes(1);
  });
  it("pagina e deduplica atividades sem assumir que a primeira pagina e todo o historico", async () => {
    const normal = client.garminGet.getMockImplementation()!;
    client.garminGet.mockImplementation(async (path: string) => {
      if (!path.startsWith("/activitylist-service/")) return normal(path);
      const start = Number(
        new URL(`https://example.test${path}`).searchParams.get("start"),
      );
      return start === 0
        ? Array.from({ length: 100 }, (_, i) =>
            garminActivity({ activityId: `test-${i}` }),
          )
        : [garminActivity({ activityId: "test-0" })];
    });
    const result = await synchronize();
    expect(result.activities).toBe(100);
    expect(
      client.garminGet.mock.calls.filter(([path]) =>
        path.startsWith("/activitylist-service/"),
      ),
    ).toHaveLength(2);
    expect(db.saveSnapshot.mock.calls[0][0].coverageStart).not.toBeNull();
  });
  it("escopa lock, chave, cache e persistencia ao aluno selecionado", async () => {
    await synchronize("aluno-b");
    expect(athletes.getAthleteApiKey).toHaveBeenCalledWith("aluno-b");
    expect(db.acquireSyncLock).toHaveBeenCalledWith("aluno-b");
    expect(db.readLastAttempt).toHaveBeenCalledWith("aluno-b");
    expect(db.saveSnapshot.mock.calls[0][1]).toBe("aluno-b");
    expect(db.releaseSyncLock).toHaveBeenCalledWith("aluno-b");
  });
});
