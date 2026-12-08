import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("../src/lib/activity-store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/lib/activity-store")>()),
  backfillSnapshotActivities: async () => {},
}));

const req = (path: string, method = "GET", data?: unknown) =>
  new Request(`http://localhost:8889${path}`, {
    method,
    headers: data === undefined ? {} : { "Content-Type": "application/json" },
    ...(data === undefined ? {} : { body: JSON.stringify(data) }),
  });
const context = (id: string) => ({ params: Promise.resolve({ id }) });
let db: typeof import("../src/lib/db");
let accessRoute: typeof import("../src/app/api/athletes/[id]/access-links/route");
let tokenRoute: typeof import("../src/app/api/athlete-access/[token]/route");
let messageRoute: typeof import("../src/app/api/athletes/[id]/messages/route");
let links: typeof import("../src/lib/access-links");
let athleteId: string;
let activityId: string;

beforeAll(async () => {
  vi.stubEnv("TURSO_DATABASE_URL", "file::memory:");
  vi.stubEnv(
    "ENCRYPTION_SECRET",
    "test-encryption-secret-long-enough-and-not-real",
  );
  db = await import("../src/lib/db");
  accessRoute = await import("../src/app/api/athletes/[id]/access-links/route");
  tokenRoute = await import("../src/app/api/athlete-access/[token]/route");
  messageRoute = await import("../src/app/api/athletes/[id]/messages/route");
  links = await import("../src/lib/access-links");
  await db.ensureAthletes();
  athleteId = (
    await db.createAthlete({
      name: "Pessoa Teste",
      email: "private@example.test",
      whatsapp: "+55 (11) 99999-0000",
      level: "Iniciante",
      schedule: { effectiveFrom: "2026-01-01", week: {}, exceptions: {} },
      raceName: "Prova",
      raceDate: null,
      raceDistanceKm: null,
      racePace: null,
      coachNotes: "nota privada",
      apiKey: "secret-api-key",
    })
  ).id;
  const activityStore = await import("../src/lib/activity-store");
  activityId = (
    await activityStore.importActivity(athleteId, {
      provider: "garmin",
      providerActivityId: "activity-1",
      name: "Corrida leve",
      sport: "Corrida",
      startedAt: "2026-03-01",
      distanceM: 5000,
      elapsedS: 1800,
    })
  ).activityId;
  await db.saveSnapshot(
    {
      athlete: {
        id: athleteId,
        name: "Pessoa Teste",
        profile: "Iniciante",
        demo: false,
        activities: [
          {
            id: activityId,
            name: "Corrida leve",
            type: "Corrida",
            start: "2026-03-01",
            distance: 5000,
            duration: 1800,
            averageHR: 150,
            maxHR: 170,
            averageSpeed: 2.7,
            aerobicEffect: 2,
            anaerobicEffect: 1,
            load: 30,
            zones: [],
            cadence: 80,
            verticalOscillation: 8,
            groundContactTime: 250,
            sets: null,
            reps: null,
            movingTime: 1750,
            elapsedTime: 1800,
            pauseCount: 1,
            pausedTime: 50,
            elevationGain: 20,
            averageCadence: 80,
            averagePower: null,
            strideLength: null,
            blocks: [],
          },
        ],
        health: [
          {
            date: "2026-03-01",
            rhr: 50,
            rhr7: 52,
            batteryWake: 70,
            batteryNow: 40,
            steps: 8000,
            stress: 20,
            sleepSeconds: 25000,
            deep: 5000,
            light: 12000,
            rem: 4000,
            sleepScore: 80,
          },
        ],
      },
      lastSync: null,
      errors: [],
      coverageStart: null,
      coverageEnd: null,
    },
    athleteId,
  );
  await db
    .database()
    .batch(
      [
        "CREATE TABLE IF NOT EXISTS athlete_access_links (id TEXT PRIMARY KEY, athlete_id TEXT NOT NULL, token_hash TEXT UNIQUE NOT NULL, expires_at TEXT NOT NULL, revoked_at TEXT, scopes TEXT NOT NULL, created_at TEXT NOT NULL)",
        "CREATE TABLE IF NOT EXISTS message_queue (id TEXT PRIMARY KEY, athlete_id TEXT NOT NULL, activity_id TEXT, message_type TEXT NOT NULL, body TEXT NOT NULL, status TEXT NOT NULL, approved_by TEXT, approved_at TEXT, attempt_count INTEGER NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)",
        "CREATE TABLE IF NOT EXISTS audit_events (id TEXT PRIMARY KEY, athlete_id TEXT, actor TEXT NOT NULL, action TEXT NOT NULL, entity_type TEXT NOT NULL, entity_id TEXT, details_json TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL)",
      ],
      "write",
    );
});
afterAll(() => {
  db?.database().close();
  vi.unstubAllEnvs();
});

describe("links de leitura e fila de mensagens", () => {
  it("emite token uma vez, persiste somente hash e retorna perfil/atividades curados", async () => {
    const response = await accessRoute.POST(
      req(`/api/athletes/${athleteId}/access-links`, "POST", {}),
      context(athleteId),
    );
    expect(response.status).toBe(201);
    const link = await response.json();
    const token = link.accessCode;
    expect(token).toHaveLength(43);
    expect(link).not.toHaveProperty("token");
    expect(new URL(link.url).pathname).toBe("/atleta");
    expect(link.url).not.toContain(token);
    const row = await db.database().execute({
      sql: "SELECT token_hash FROM athlete_access_links WHERE id=?",
      args: [link.id],
    });
    expect(String(row.rows[0].token_hash)).toBe(links.hashAccessToken(token));
    expect(String(row.rows[0].token_hash)).not.toContain(token);
    const view = await tokenRoute.GET(req(`/api/athlete-access/${token}`), {
      params: Promise.resolve({ token }),
    });
    expect(view.status).toBe(200);
    expect(view.headers.get("cache-control")).toContain("no-store");
    expect(view.headers.get("x-robots-tag")).toContain("noindex");
    const data = await view.json();
    expect(data.athlete.name).toBe("Pessoa Teste");
    expect(data.activities[0]).toMatchObject({
      id: activityId,
      name: "Corrida leve",
      type: "Corrida",
      start: "2026-03-01",
      distance: 5000,
      duration: 1800,
      movingTime: null,
      elevationGain: null,
      laps: [],
    });
    expect(JSON.stringify(data)).not.toMatch(
      /notes|email|whatsapp|apiKey|ciphertext|averageHR|rhr|stress/i,
    );
    expect(data.health[0]).toEqual({ date: "2026-03-01", sleepScore: 80 });
  });

  it("rejeita token malformado, revogado e expirado", async () => {
    expect(await links.athleteView("x")).toBeNull();
    const created = await links.createAccessLink(athleteId);
    expect(await links.revokeAccessLink(athleteId, created.id)).toBe(true);
    expect(await links.athleteView(created.token)).toBeNull();
    const expired = await links.createAccessLink(athleteId);
    await db.database().execute({
      sql: "UPDATE athlete_access_links SET expires_at=? WHERE id=?",
      args: ["2000-01-01T00:00:00.000Z", expired.id],
    });
    expect(await links.athleteView(expired.token)).toBeNull();
    const listed = await links.listAccessLinks(athleteId);
    expect(JSON.stringify(listed)).not.toContain(expired.token);
    expect(JSON.stringify(listed)).not.toContain("token_hash");
  });

  it("exige aprovação, permite edição só em rascunho e abre WhatsApp sem marcar enviado", async () => {
    const draftResponse = await messageRoute.POST(
      req(`/api/athletes/${athleteId}/messages`, "POST", { activityId }),
      context(athleteId),
    );
    expect(draftResponse.status).toBe(201);
    const draft = await draftResponse.json();
    expect(draft.status).toBe("draft");
    expect(draft.body).toContain("5.0 km");
    expect(draft.body).not.toMatch(/\b(150|170|80 bpm|FC)\b/i);
    const open = await messageRoute.PATCH(
      req(`/api/athletes/${athleteId}/messages`, "PATCH", {
        action: "open",
        messageId: draft.id,
      }),
      context(athleteId),
    );
    expect(open.status).toBe(409);
    expect(
      (
        await messageRoute.PATCH(
          req(`/api/athletes/${athleteId}/messages`, "PATCH", {
            action: "edit",
            messageId: draft.id,
            body: "Olá! Como foi seu treino?",
          }),
          context(athleteId),
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await messageRoute.PATCH(
          req(`/api/athletes/${athleteId}/messages`, "PATCH", {
            action: "approve",
            messageIds: [draft.id],
            approvedBy: "coach-local",
          }),
          context(athleteId),
        )
      ).status,
    ).toBe(200);
    const opened = await messageRoute.PATCH(
      req(`/api/athletes/${athleteId}/messages`, "PATCH", {
        action: "open",
        messageId: draft.id,
      }),
      context(athleteId),
    );
    expect(opened.status).toBe(200);
    const openedData = await opened.json();
    expect(openedData.status).toBe("opened");
    expect(openedData.url).toContain("https://wa.me/5511999990000?");
    expect(openedData.url).toContain(
      encodeURIComponent("Olá! Como foi seu treino?"),
    );
    const messages = await messageRoute.GET(
      req(`/api/athletes/${athleteId}/messages`),
      context(athleteId),
    );
    expect((await messages.json()).messages[0].status).toBe("opened");
    const audits = await db
      .database()
      .execute("SELECT action FROM audit_events WHERE athlete_id=?", [
        athleteId,
      ]);
    expect(audits.rows.map((row) => String(row.action))).toEqual([
      "message_approved",
      "message_opened",
    ]);
  });
});
