import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
vi.mock("server-only", () => ({}));

describe("persistência de atletas", () => {
  let dir: string;
  let api: typeof import("../src/lib/db");
  beforeAll(async () => {
    const parent = join(tmpdir(), "kilo");
    mkdirSync(parent, { recursive: true });
    dir = mkdtempSync(join(parent, "coachpulse-test-"));
    process.env.TURSO_DATABASE_URL = `file:${join(dir, "test.db").replace(/\\/g, "/")}`;
    process.env.ENCRYPTION_SECRET =
      "segredo-sintetico-de-teste-com-tamanho-suficiente";
    process.env.GARMIN_PERSONAL_API_KEY = "";
    process.env.garmin_token = "api-key-sintetica-nao-real";
    api = await import("../src/lib/db");
  });
  afterAll(() => {
    delete process.env.GARMIN_PERSONAL_API_KEY;
    delete process.env.garmin_token;
    delete process.env.ENCRYPTION_SECRET;
    delete process.env.TURSO_DATABASE_URL;
    if (dir) {
      try {
        api.database().close();
      } catch {
        /* client pode não expor close no adapter */
      }
      try {
        rmSync(dir, { recursive: true, force: true });
      } catch {
        /* SQLite mantém arquivos temporários no Windows */
      }
    }
  });
  it("inicializa principal, chave cifrada e demos sem vazar credencial", async () => {
    await api.initializeDatabase();
    const legacy = {
      athlete: {
        id: "guilherme",
        name: "Nome legado",
        profile: "Sintético",
        demo: false,
        activities: Array.from({ length: 65 }, (_, i) => ({
          id: `legacy-${i}`,
        })),
        health: [{ date: "2026-01-01", rhr: 51 }],
      },
      lastSync: "2026-01-02T00:00:00.000Z",
      errors: [],
      coverageStart: "2025-11-01",
      coverageEnd: "2026-01-02",
    };
    await api.database().execute({
      sql: "INSERT INTO app_state (key,value) VALUES (?,?)",
      args: ["snapshot", JSON.stringify(legacy)],
    });
    const profiles = await api.listAthletes();
    expect(profiles).toHaveLength(4);
    const principal = profiles.find((p) => p.id === "guilherme")!;
    const schema = await api.database().execute("PRAGMA table_info(athletes)");
    const columnNames = schema.rows.map((row) => String(row.name));
    expect(columnNames).toEqual(
      expect.arrayContaining([
        "prova_alvo_data",
        "prova_alvo_distancia_km",
        "prova_alvo_pace_objetivo",
      ]),
    );
    expect(columnNames).not.toEqual(
      expect.arrayContaining(["data", "distancia_km", "pace_objetivo"]),
    );
    expect(principal.principal).toBe(true);
    expect(principal.connectionLabel).toBe("Conectado (••••real)");
    expect(JSON.stringify(profiles)).not.toContain(
      "api-key-sintetica-nao-real",
    );
    expect(await api.getAthleteApiKey("guilherme")).toBe(
      "api-key-sintetica-nao-real",
    );
    expect(await api.getAthleteApiKey("demo-0")).toBeNull();
    expect(await api.readSnapshot()).toMatchObject({
      lastSync: legacy.lastSync,
      coverageStart: legacy.coverageStart,
      coverageEnd: legacy.coverageEnd,
      athlete: {
        activities: Array.from({ length: 65 }, (_, i) => ({
          id: `legacy-${i}`,
        })),
        health: legacy.athlete.health,
      },
    });
  });
  it("impede mutação dos demos e grava notas/alertas idempotentes", async () => {
    const profiles = await api.listAthletes();
    const demo = profiles.find((p) => p.demo)!;
    await expect(
      api.updateAthlete(demo.id, { ...demo, apiKey: undefined }),
    ).rejects.toThrow(/somente leitura/);
    const note = await api.addConsultationNote(
      "guilherme",
      "Anotação sintética",
    );
    expect(note.text).toBe("Anotação sintética");
    const alert = {
      date: "2026-01-01",
      kind: "test",
      title: "Alerta sintético",
      detail: "Detalhe sintético",
    };
    await api.savePhysiologicalAlerts("guilherme", [alert]);
    await api.savePhysiologicalAlerts("guilherme", [
      { ...alert, title: "Atualizado" },
    ]);
    const managed = await api.getAthlete("guilherme");
    expect(managed?.notes).toContainEqual(note);
    expect(managed?.alerts).toHaveLength(1);
    expect(managed?.alerts[0].title).toBe("Atualizado");
    await expect(
      api.addConsultationNote(demo.id, "não permitido"),
    ).rejects.toThrow(/demonstração/);
    await expect(
      api.addConsultationNote("inexistente", "não permitido"),
    ).rejects.toThrow(/inexistente/);
    await expect(
      api.savePhysiologicalAlerts("inexistente", [alert]),
    ).rejects.toThrow(/inexistente/);
    await api.savePhysiologicalAlerts("guilherme", []);
  });
  it("não reimporta chave apagada, permite rotação sem expor ciphertext", async () => {
    const profile = (await api.listAthletes()).find(
      (p) => p.id === "guilherme",
    )!;
    const clearInput = { ...profile, clearApiKey: true };
    await api.updateAthlete("guilherme", clearInput);
    process.env.GARMIN_PERSONAL_API_KEY = "outra-chave-sintetica";
    api.database().close();
    vi.resetModules();
    api = await import("../src/lib/db");
    await api.ensureAthletes();
    expect(await api.getAthleteApiKey("guilherme")).toBeNull();
    expect((await api.readSnapshot()).athlete.activities).toHaveLength(65);
    const rotated = await api.updateAthlete("guilherme", {
      ...profile,
      apiKey: "chave-rotacionada-sintetica",
    });
    expect(rotated?.connectionLabel).toBe("Conectado (••••tica)");
    expect(JSON.stringify(rotated)).not.toContain(
      "chave-rotacionada-sintetica",
    );
    expect(await api.getAthleteApiKey("guilherme")).toBe(
      "chave-rotacionada-sintetica",
    );
    await api.updateAthlete("guilherme", {
      ...profile,
      name: "Nome editado sem campo de chave",
    });
    expect(await api.getAthleteApiKey("guilherme")).toBe(
      "chave-rotacionada-sintetica",
    );
    const {
      id: _id,
      demo: _demo,
      principal: _principal,
      connected: _connected,
      connectionLabel: _label,
      createdAt: _created,
      updatedAt: _updated,
      ...createInput
    } = profile;
    const created = await api.createAthlete({
      ...createInput,
      name: "Atleta sintético novo",
      apiKey: undefined,
    });
    expect(created.connected).toBe(false);
    expect(await api.getAthleteApiKey(created.id)).toBeNull();
    expect((await api.getAthlete(created.id))?.athlete.profile).toBe(
      created.level,
    );
  });
});
