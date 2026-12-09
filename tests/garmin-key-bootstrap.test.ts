import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
vi.mock("server-only", () => ({}));
let dir: string;
let db: typeof import("../src/lib/db");
beforeAll(async () => {
  const parent = join(tmpdir(), "kilo");
  mkdirSync(parent, { recursive: true });
  dir = mkdtempSync(join(parent, "coachpulse-key-bootstrap-"));
  process.env.TURSO_DATABASE_URL = `file:${join(dir, "db.sqlite").replace(/\\/g, "/")}`;
  process.env.ENCRYPTION_SECRET =
    "synthetic-bootstrap-encryption-secret-long-enough";
  delete process.env.GARMIN_PERSONAL_API_KEY;
  delete process.env.garmin_token;
  db = await import("../src/lib/db");
});
afterAll(() => {
  try {
    db?.database().close();
  } catch {}
  delete process.env.TURSO_DATABASE_URL;
  delete process.env.ENCRYPTION_SECRET;
  delete process.env.GARMIN_PERSONAL_API_KEY;
  delete process.env.garmin_token;
  try {
    if (dir) rmSync(dir, { recursive: true, force: true });
  } catch {}
});
describe("importação única da chave-piloto quando variável é adicionada depois do bootstrap", () => {
  it("não marca como consumida sem chave, importa a chave e não a reimporta após exclusão", async () => {
    await db.ensureAthletes();
    let marker = await db
      .database()
      .execute({
        sql: "SELECT key FROM app_migrations WHERE key='personal-api-key-import-v1'",
      });
    expect(marker.rows).toHaveLength(0);
    expect(await db.getAthleteApiKey("guilherme")).toBeNull();
    db.database().close();
    vi.resetModules();
    process.env.garmin_token = "synthetic-pilot-key-initial-123456";
    db = await import("../src/lib/db");
    await db.ensureAthletes();
    expect(await db.getAthleteApiKey("guilherme")).toBe(
      "synthetic-pilot-key-initial-123456",
    );
    const profile = (await db.getAthlete("guilherme"))!.profile;
    await db.updateAthlete("guilherme", { ...profile, clearApiKey: true });
    db.database().close();
    vi.resetModules();
    process.env.garmin_token = "synthetic-pilot-key-second-987654";
    db = await import("../src/lib/db");
    await db.ensureAthletes();
    expect(await db.getAthleteApiKey("guilherme")).toBeNull();
    marker = await db
      .database()
      .execute({
        sql: "SELECT key FROM app_migrations WHERE key='personal-api-key-import-v1'",
      });
    expect(marker.rows).toHaveLength(1);
  });
});
