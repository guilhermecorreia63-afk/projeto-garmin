import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { defaultSchedule } from "../src/lib/attendance";
import type { AthleteInput } from "../src/lib/management-types";
vi.mock("server-only", () => ({}));
let db: typeof import("../src/lib/db"),
  races: typeof import("../src/lib/athlete-races"),
  athleteId: string;
const input: AthleteInput = {
  name: "Atleta com calendário",
  email: "races@example.test",
  whatsapp: "+5511999991111",
  level: "Intermediário",
  schedule: defaultSchedule("2026-01-01"),
  raceName: "Meia antiga",
  raceDate: "2027-04-11",
  raceDistanceKm: 21.1,
  racePace: 5.5,
  coachNotes: "Nota privada",
};
beforeAll(async () => {
  process.env.TURSO_DATABASE_URL = "file::memory:";
  process.env.ENCRYPTION_SECRET = "synthetic-race-calendar-encryption-secret";
  process.env.GARMIN_PERSONAL_API_KEY = "";
  db = await import("../src/lib/db");
  races = await import("../src/lib/athlete-races");
  await db.ensureAthletes();
  athleteId = (await db.createAthlete(input)).id;
});
afterAll(() => {
  db?.database().close();
  delete process.env.TURSO_DATABASE_URL;
  delete process.env.ENCRYPTION_SECRET;
  delete process.env.GARMIN_PERSONAL_API_KEY;
});
describe("calendário com várias provas por atleta", () => {
  it("migra a prova antiga e adiciona outras sem substituir eventos anteriores", async () => {
    const initial = await races.listAthleteRaces(athleteId);
    expect(initial).toHaveLength(1);
    expect(initial[0]).toMatchObject({
      name: "Meia antiga",
      isPrimary: true,
      source: "legacy",
    });
    const second = await races.saveAthleteRace(
      athleteId,
      {
        name: "Corrida de Rua",
        date: "2027-06-20",
        distanceKm: 10,
        paceMinPerKm: 4.5,
        isPrimary: false,
      },
      undefined,
      "coach",
    );
    expect(second?.isPrimary).toBe(false);
    const third = await races.saveAthleteRace(
      athleteId,
      {
        name: "Maratona",
        date: "2027-10-10",
        distanceKm: 42.195,
        paceMinPerKm: null,
        isPrimary: true,
      },
      undefined,
      "coach",
    );
    expect(third?.isPrimary).toBe(true);
    const all = await races.listAthleteRaces(athleteId);
    expect(all.map((r) => r.name).sort()).toEqual([
      "Corrida de Rua",
      "Maratona",
      "Meia antiga",
    ]);
    expect(all.filter((r) => r.isPrimary).map((r) => r.name)).toEqual([
      "Maratona",
    ]);
    const profile = await db.database().execute({
      sql: "SELECT prova_alvo_nome,prova_alvo_data FROM athletes WHERE id=?",
      args: [athleteId],
    });
    expect(profile.rows[0]).toMatchObject({
      prova_alvo_nome: "Maratona",
      prova_alvo_data: "2027-10-10",
    });
  });
  it("edita e remove uma prova, promovendo a próxima e emitindo avisos do atleta", async () => {
    const all = await races.listAthleteRaces(athleteId);
    const second = all.find((r) => r.name === "Corrida de Rua")!;
    await races.saveAthleteRace(
      athleteId,
      {
        name: "10K da Cidade",
        date: "2027-07-01",
        distanceKm: 10,
        paceMinPerKm: 4.4,
        isPrimary: false,
      },
      second.id,
      "athlete",
    );
    const alerts = await db.database().execute({
      sql: "SELECT title FROM coach_notifications WHERE athlete_id=? AND kind LIKE 'race.%' ORDER BY created_at",
      args: [athleteId],
    });
    expect(alerts.rows).toHaveLength(1);
    expect(String(alerts.rows[0].title)).toContain("Prova atualizada");
    const primary = (await races.listAthleteRaces(athleteId)).find(
      (r) => r.isPrimary,
    )!;
    expect(
      await races.cancelAthleteRace(athleteId, primary.id, "athlete"),
    ).toBe(true);
    const remaining = await races.listAthleteRaces(athleteId);
    expect(remaining.filter((r) => r.isPrimary)).toHaveLength(1);
    expect(remaining.find((r) => r.isPrimary)?.name).toBe("Meia antiga");
    expect(
      (
        await db.database().execute({
          sql: "SELECT count(*) AS n FROM coach_notifications WHERE athlete_id=?",
          args: [athleteId],
        })
      ).rows[0].n,
    ).toBe(2);
  });
  it("não permite alterar provas de demonstração ou de outro atleta", async () => {
    const demo = (await races.listAthleteRaces("demo-0"))[0];
    expect(demo).toBeUndefined();
    expect(
      await races.saveAthleteRace("demo-0", {
        name: "Prova",
        date: "2027-01-01",
        distanceKm: 5,
        paceMinPerKm: null,
        isPrimary: true,
      }),
    ).toBeNull();
    const foreign = await races.listAthleteRaces("guilherme");
    expect(
      await races.cancelAthleteRace("guilherme", foreign[0]?.id || "missing"),
    ).toBe(false);
  });
});
