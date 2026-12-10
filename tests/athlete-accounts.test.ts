import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
let db: typeof import("../src/lib/db"),
  accounts: typeof import("../src/lib/athlete-accounts"),
  links: typeof import("../src/lib/access-links"),
  auth: typeof import("../src/lib/coach-auth"),
  raceRoute: typeof import("../src/app/api/athlete/me/race/route");
let athleteId: string;
let invite: string;
let account: { accountId: string; athleteId: string; username: string };
beforeAll(async () => {
  process.env.TURSO_DATABASE_URL = "file::memory:";
  process.env.ENCRYPTION_SECRET =
    "synthetic-athlete-account-encryption-secret-32-bytes";
  process.env.COACH_SESSION_SECRET =
    "synthetic-athlete-session-secret-at-least-32-bytes";
  process.env.GARMIN_PERSONAL_API_KEY = "";
  delete process.env.garmin_token;
  db = await import("../src/lib/db");
  accounts = await import("../src/lib/athlete-accounts");
  links = await import("../src/lib/access-links");
  auth = await import("../src/lib/coach-auth");
  raceRoute = await import("../src/app/api/athlete/me/race/route");
  await db.ensureAthletes();
  const schedule = (await import("../src/lib/attendance")).defaultSchedule(
    "2026-12-01",
  );
  athleteId = (
    await db.createAthlete({
      name: "Atleta com Conta",
      email: "athlete@example.test",
      whatsapp: "+5511999991111",
      level: "Intermediário",
      schedule,
      raceName: "",
      raceDate: null,
      raceDistanceKm: null,
      racePace: null,
      coachNotes: "Nota privada não é compartilhada",
    })
  ).id;
  invite = (
    await links.createAccessLink(athleteId, [
      "profile",
      "activities",
      "health",
      "goals",
      "messages",
    ])
  ).token;
});
afterAll(() => {
  db?.database().close();
  delete process.env.TURSO_DATABASE_URL;
  delete process.env.ENCRYPTION_SECRET;
  delete process.env.COACH_SESSION_SECRET;
  delete process.env.GARMIN_PERSONAL_API_KEY;
  delete process.env.garmin_token;
});
describe("conta individual, chave Garmin e prova do atleta", () => {
  it("ativa convite uma vez, armazena senha com salt e revoga o código de inscrição", async () => {
    const created = await accounts.registerAthleteAccount(
      invite,
      "Erica.Runner",
      "senha-segura-sintetica-123",
    );
    expect(created).not.toBeNull();
    if (!created) throw new Error("convite válido não criou a conta");
    account = created;
    expect(account).toMatchObject({ athleteId, username: "erica.runner" });
    expect(await links.resolveAthleteAccess(invite)).toBeNull();
    const row = await db.database().execute({
      sql: "SELECT password_salt,password_hash FROM athlete_accounts WHERE athlete_id=?",
      args: [athleteId],
    });
    expect(String(row.rows[0].password_salt)).not.toBe("");
    expect(String(row.rows[0].password_hash)).not.toContain(
      "senha-segura-sintetica-123",
    );
  });
  it("autentica com usuário e senha, rejeita senha errada e amarra sessão a role e atleta", async () => {
    await expect(
      accounts.loginAthleteAccount("ERICA.RUNNER", "senha-incorreta-sintetica"),
    ).resolves.toBeNull();
    const logged = await accounts.loginAthleteAccount(
      "erica.runner",
      "senha-segura-sintetica-123",
    );
    expect(logged).toMatchObject({ accountId: account.accountId, athleteId });
    const token = auth.createAthleteSession(account.accountId, athleteId);
    expect(auth.verifyAthleteSession(token)).toMatchObject({
      accountId: account.accountId,
      athleteId,
    });
    expect(auth.verifyCoachSession(token)).toBe(false);
    expect(
      await accounts.athleteAccountIsActive(account.accountId, athleteId),
    ).toBe(true);
  });
  it('altera usuário/senha com confirmação e invalida sessões antigas após troca da senha',async()=>{
    const before=auth.verifyAthleteSession(auth.createAthleteSession(account.accountId,athleteId));expect(before).not.toBeNull();if(!before)throw Error('sessão de teste inválida');
    const changed=await accounts.changeAthleteCredentials(account.accountId,athleteId,'senha-segura-sintetica-123',{username:'erica.nova',password:'nova-senha-de-atleta-segura-2026'});expect(changed).toMatchObject({username:'erica.nova',passwordChanged:true});
    expect(await accounts.athleteAccountIsActive(account.accountId,athleteId,before.issuedAt)).toBe(false);
    expect(await accounts.loginAthleteAccount('erica.runner','senha-segura-sintetica-123')).toBeNull();
    expect(await accounts.loginAthleteAccount('erica.nova','nova-senha-de-atleta-segura-2026')).toMatchObject({accountId:account.accountId,athleteId,username:'erica.nova'});
  });
  it("cifra a chave individual e nunca a devolve nas respostas", async () => {
    const key = "synthetic-garmin-personal-api-key-not-real";
    const label = await accounts.setAthleteGarminKey(athleteId, key);
    expect(label).toBe("Conectado (••••real)");
    expect(await db.getAthleteApiKey(athleteId)).toBe(key);
    const row = await db.database().execute({
      sql: "SELECT garmin_api_key_encrypted,key_last4 FROM athletes WHERE id=?",
      args: [athleteId],
    });
    expect(String(row.rows[0].garmin_api_key_encrypted)).toMatch(/^v1\./);
    expect(String(row.rows[0].garmin_api_key_encrypted)).not.toContain(key);
    expect(String(row.rows[0].key_last4)).toBe("real");
    await accounts.removeAthleteGarminKey(athleteId);
    expect(await db.getAthleteApiKey(athleteId)).toBeNull();
  });
  it("salva prova, registra aviso para o coach e mantém notas privadas", async () => {
    const cookie = auth.createAthleteSession(account.accountId, athleteId);
    const response = await raceRoute.POST(
      new Request("http://localhost:8890/api/athlete/me/race", {
        method: "POST",
        headers: {
          host: "localhost:8890",
          origin: "http://localhost:8890",
          cookie: `${auth.athleteCookieName}=${cookie}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          name: "Corrida de Primavera",
          date: "2027-04-25",
          distanceKm: 21.1,
          paceMinPerKm: 5.5,
        }),
      }),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      updated: true,
      coachNotified: true,
    });
    const profile = await db.getAthlete(athleteId);
    expect(profile?.profile.level).toBe("Intermediário");
    const row = await db.database().execute({
      sql: "SELECT prova_alvo_nome,prova_alvo_data,prova_alvo_distancia_km,prova_alvo_pace_objetivo FROM athletes WHERE id=?",
      args: [athleteId],
    });
    expect(row.rows[0]).toMatchObject({
      prova_alvo_nome: "Corrida de Primavera",
      prova_alvo_data: "2027-04-25",
      prova_alvo_distancia_km: 21.1,
      prova_alvo_pace_objetivo: 5.5,
    });
    const notifications = await db.database().execute({
      sql: "SELECT athlete_id,kind,title,body FROM coach_notifications",
    });
    expect(notifications.rows).toHaveLength(1);
    expect(String(notifications.rows[0].title)).toContain(
      "Corrida de Primavera",
    );
    expect(String(notifications.rows[0].body)).not.toContain("Nota privada");
    expect((await db.getAthlete(athleteId))?.notes).toHaveLength(0);
  });
  it("exige convite real e não permite contas para demos", async () => {
    await expect(
      accounts.registerAthleteAccount(
        "invalid-code",
        "demo.user",
        "senha-segura-sintetica",
      ),
    ).resolves.toBeNull();
    const demoInvite = await links.createAccessLink("demo-0", ["profile"]);
    await expect(
      accounts.registerAthleteAccount(
        demoInvite.token,
        "demo.user",
        "senha-segura-sintetica",
      ),
    ).resolves.toBeNull();
    await expect(
      accounts.registerAthleteAccount(
        invite,
        "other.user",
        "senha-segura-sintetica-123",
      ),
    ).resolves.toBeNull();
  });
});
