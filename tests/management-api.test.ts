import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { defaultSchedule } from "../src/lib/attendance";
import type { AthleteInput } from "../src/lib/management-types";
vi.mock("server-only", () => ({}));

const request = (
  path: string,
  method = "GET",
  data?: unknown,
  origin?: string,
) =>
  new Request(`http://localhost:8889${path}`, {
    method,
    headers: {
      ...(data === undefined ? {} : { "Content-Type": "application/json" }),
      ...(origin ? { Origin: origin } : {}),
    },
    ...(data === undefined ? {} : { body: JSON.stringify(data) }),
  });
const context = (id: string) => ({ params: Promise.resolve({ id }) });
let repo: typeof import("../src/lib/db");
let collection: typeof import("../src/app/api/athletes/route");
let individual: typeof import("../src/app/api/athletes/[id]/route");
let calendar: typeof import("../src/app/api/athletes/[id]/schedule/route");
let notes: typeof import("../src/app/api/athletes/[id]/notes/route");
let id: string;
const secretKey = "synthetic-personal-key-never-expose-9876";
const input: AthleteInput = {
  name: "Atleta de Teste",
  email: "aluno@example.test",
  whatsapp: "+55 11 99999-1234",
  level: "Intermediário",
  schedule: defaultSchedule("2026-11-01"),
  raceName: "Corrida de teste",
  raceDate: "2026-12-27",
  raceDistanceKm: 10,
  racePace: 5.5,
  coachNotes: "Cadastro sintético",
  apiKey: secretKey,
};

beforeAll(async () => {
  vi.stubEnv("TURSO_DATABASE_URL", "file::memory:");
  vi.stubEnv(
    "ENCRYPTION_SECRET",
    "test-encryption-secret-long-enough-and-not-real",
  );
  vi.stubEnv("GARMIN_PERSONAL_API_KEY", "");
  repo = await import("../src/lib/db");
  collection = await import("../src/app/api/athletes/route");
  individual = await import("../src/app/api/athletes/[id]/route");
  calendar = await import("../src/app/api/athletes/[id]/schedule/route");
  notes = await import("../src/app/api/athletes/[id]/notes/route");
});
afterAll(() => {
  repo?.database().close();
  vi.unstubAllEnvs();
});

describe("rotas de gestao em banco isolado", () => {
  it("cadastra aluno e retorna somente status mascarado da chave", async () => {
    const response = await collection.POST(
      request("/api/athletes", "POST", input),
    );
    expect(response.status).toBe(201);
    const body = await response.json();
    id = body.id;
    expect(body.connectionLabel).toBe("Conectado (••••9876)");
    expect(JSON.stringify(body)).not.toContain(secretKey);
    expect(body).not.toHaveProperty("apiKey");
    const row = await repo.database().execute({
      sql: "SELECT garmin_api_key_encrypted FROM athletes WHERE id=?",
      args: [id],
    });
    expect(String(row.rows[0].garmin_api_key_encrypted)).toMatch(/^v1\./);
    expect(String(row.rows[0].garmin_api_key_encrypted)).not.toContain(
      secretKey,
    );
    expect(await repo.getAthleteApiKey(id)).toBe(secretKey);
  });
  it("consulta e edita metadados sem sobrescrever a chave ou expor credenciais", async () => {
    const { apiKey: _key, ...update } = input;
    const response = await individual.PUT(
      request(`/api/athletes/${id}`, "PUT", {
        ...update,
        name: "Aluno Atualizado",
      }),
      context(id),
    );
    expect(response.status).toBe(200);
    expect(await repo.getAthleteApiKey(id)).toBe(secretKey);
    const get = await individual.GET(
      request(`/api/athletes/${id}`),
      context(id),
    );
    const body = await get.json();
    expect(body.profile.name).toBe("Aluno Atualizado");
    expect(body.athlete.name).toBe("Aluno Atualizado");
    expect(JSON.stringify(body)).not.toContain(secretKey);
    expect(JSON.stringify(body)).not.toContain("garmin_api_key_encrypted");
  });
  it("remaneja Longao de sabado para domingo e preserva o padrao semanal", async () => {
    const response = await calendar.PATCH(
      request(`/api/athletes/${id}/schedule`, "PATCH", {
        from: "2026-11-14",
        to: "2026-11-15",
        mode: "move",
      }),
      context(id),
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.schedule.week["6"].modality).toBe("Longão");
    expect(body.schedule.exceptions["2026-11-14"]).toMatchObject({
      modality: "Descanso",
      movedTo: "2026-11-15",
    });
    expect(body.schedule.exceptions["2026-11-15"]).toMatchObject({
      modality: "Longão",
      movedFrom: "2026-11-14",
    });
    expect(await repo.getAthleteApiKey(id)).toBe(secretKey);
  });
  it("salva consulta datada e isola notas por aluno", async () => {
    const response = await notes.POST(
      request(`/api/athletes/${id}/notes`, "POST", {
        text: "Revisamos a rotina de recuperação.",
      }),
      context(id),
    );
    expect(response.status).toBe(201);
    expect((await response.json()).createdAt).toBeTruthy();
    expect((await repo.getAthlete(id))?.notes).toHaveLength(1);
    expect((await repo.getAthlete("guilherme"))?.notes).toHaveLength(0);
  });
  it("permite ajustar metas de um treino movido sem apagar a origem ou alterar o padrao", async () => {
    const response = await calendar.PATCH(
      request(`/api/athletes/${id}/schedule`, "PATCH", {
        date: "2026-11-15",
        plan: { modality: "Longão", distanceKm: 18.5, durationMinutes: 100 },
      }),
      context(id),
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.schedule.exceptions["2026-11-15"]).toMatchObject({
      movedFrom: "2026-11-14",
      distanceKm: 18.5,
      durationMinutes: 100,
    });
    expect(body.schedule.week["6"].distanceKm).toBeNull();
  });
  it("valida datas, campos e origens, e impede mutacao de demonstracao", async () => {
    expect(
      (
        await collection.POST(
          request("/api/athletes", "POST", {
            ...input,
            raceDate: "2026-02-31",
          }),
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await collection.POST(
          request("/api/athletes", "POST", input, "https://evil.example"),
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await individual.PUT(
          request("/api/athletes/demo-0", "PUT", input),
          context("demo-0"),
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await individual.GET(
          request("/api/athletes/missing"),
          context("missing"),
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await calendar.PATCH(
          request(`/api/athletes/${id}/schedule`, "PATCH", {
            from: "2026-11-14",
            to: "2026-11-22",
            mode: "move",
          }),
          context(id),
        )
      ).status,
    ).toBe(400);
  });
  it("remove a chave sem destruir o cadastro, as notas e as excecoes", async () => {
    const saved = (await repo.getAthlete(id))!.profile;
    const response = await individual.PUT(
      request(`/api/athletes/${id}`, "PUT", { ...saved, clearApiKey: true }),
      context(id),
    );
    expect(response.status).toBe(200);
    expect((await response.json()).connected).toBe(false);
    expect(await repo.getAthleteApiKey(id)).toBeNull();
    expect((await repo.getAthlete(id))?.notes).toHaveLength(1);
    expect(
      (await repo.getAthlete(id))?.profile.schedule.exceptions["2026-11-15"],
    ).toBeTruthy();
  });
});
