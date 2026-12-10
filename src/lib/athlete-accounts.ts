import "server-only";
import { randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import { database, ensureAthletes, initializeDatabase } from "./db";
import { encryptApiKey } from "./crypto";
import { resolveAthleteAccess } from "./access-links";
import { ApiError } from "./api-utils";

export class AthleteAccountConflict extends ApiError {
  constructor(message = "Não foi possível criar a conta com estes dados.") {
    super(409, message);
  }
}
async function passwordDigest(password: string, salt: Buffer): Promise<Buffer> {
  return await new Promise((resolve, reject) =>
    scrypt(
      password,
      salt,
      64,
      { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 },
      (error, derived) => (error ? reject(error) : resolve(derived)),
    ),
  );
}
export async function registerAthleteAccount(
  inviteCode: string,
  usernameInput: string,
  password: string,
) {
  const access = await resolveAthleteAccess(inviteCode);
  if (!access || !access.scopes.has("profile")) return null;
  await ensureAthletes();
  const athlete = await database().execute({
    sql: "SELECT demo FROM athletes WHERE id=?",
    args: [access.athleteId],
  });
  if (!athlete.rows[0] || Boolean(athlete.rows[0].demo)) return null;
  const account = await database().execute({
    sql: "SELECT id FROM athlete_accounts WHERE athlete_id=?",
    args: [access.athleteId],
  });
  if (account.rows.length)
    throw new AthleteAccountConflict(
      "Este atleta já possui conta. Entre com usuário e senha.",
    );
  const username = usernameInput.normalize("NFKC").trim().toLowerCase();
  const existing = await database().execute({
    sql: "SELECT 1 FROM athlete_accounts WHERE username=? COLLATE NOCASE",
    args: [username],
  });
  if (existing.rows.length)
    throw new AthleteAccountConflict(
      "Este usuário já está em uso. Escolha outro.",
    );
  const salt = randomBytes(16),
    digest = await passwordDigest(password, salt),
    id = randomUUID(),
    stamp = new Date().toISOString();
  try {
    const results = await database().batch(
      [
        {
          sql: "INSERT INTO athlete_accounts(id,athlete_id,username,password_salt,password_hash,password_changed_at,disabled_at,created_at,updated_at,last_login_at) SELECT ?,?,?,?,?,?,NULL,?,?,? WHERE EXISTS(SELECT 1 FROM athlete_access_links WHERE id=? AND athlete_id=? AND revoked_at IS NULL AND expires_at>?)",
          args: [
            id,
            access.athleteId,
            username,
            salt.toString("base64url"),
            digest.toString("base64url"),
            stamp,
            stamp,
            stamp,
            stamp,
            access.linkId,
            access.athleteId,
            stamp,
          ],
        },
        {
          sql: "UPDATE athlete_access_links SET revoked_at=? WHERE id=? AND athlete_id=? AND EXISTS(SELECT 1 FROM athlete_accounts WHERE id=? AND athlete_id=?)",
          args: [stamp, access.linkId, access.athleteId, id, access.athleteId],
        },
        {
          sql: "INSERT INTO audit_events(id,athlete_id,actor,action,entity_type,entity_id,details_json,created_at) SELECT ?,?,'athlete','account.registered','athlete_account',?,'{}',? WHERE EXISTS(SELECT 1 FROM athlete_accounts WHERE id=? AND athlete_id=?)",
          args: [
            randomUUID(),
            access.athleteId,
            id,
            stamp,
            id,
            access.athleteId,
          ],
        },
      ],
      "write",
    );
    if (results[0].rowsAffected !== 1) return null;
    return { accountId: id, athleteId: access.athleteId, username };
  } catch (error) {
    if (
      String((error as { code?: string })?.code || "")
        .toUpperCase()
        .includes("CONSTRAINT")
    )
      throw new AthleteAccountConflict(
        "Usuário já utilizado ou convite expirado.",
      );
    throw error;
  }
}
export async function loginAthleteAccount(
  usernameInput: string,
  password: string,
) {
  await initializeDatabase();
  const username = usernameInput.normalize("NFKC").trim().toLowerCase();
  const result = await database().execute({
    sql: "SELECT a.id,a.athlete_id,a.password_salt,a.password_hash FROM athlete_accounts a JOIN athletes p ON p.id=a.athlete_id WHERE a.username=? COLLATE NOCASE AND a.disabled_at IS NULL AND p.demo=0",
    args: [username],
  });
  const row = result.rows[0];
  const salt = row
    ? Buffer.from(String(row.password_salt), "base64url")
    : Buffer.alloc(16, 0x61);
  const expected = row
    ? Buffer.from(String(row.password_hash), "base64url")
    : Buffer.alloc(64, 0x61);
  const actual = await passwordDigest(password, salt);
  if (
    !row ||
    actual.length !== expected.length ||
    !timingSafeEqual(actual, expected)
  )
    return null;
  const stamp = new Date().toISOString();
  await database().execute({
    sql: "UPDATE athlete_accounts SET last_login_at=?,updated_at=? WHERE id=?",
    args: [stamp, stamp, row.id],
  });
  return {
    accountId: String(row.id),
    athleteId: String(row.athlete_id),
    username,
  };
}
export async function athleteAccountIsActive(
  accountId: string,
  athleteId: string,
  issuedAt?:number,
) {
  await initializeDatabase();
  const r = await database().execute({
    sql: "SELECT 1 FROM athlete_accounts a JOIN athletes p ON p.id=a.athlete_id WHERE a.id=? AND a.athlete_id=? AND a.disabled_at IS NULL AND p.demo=0 AND (a.password_changed_at IS NULL OR a.password_changed_at<=?)",
    args: [accountId, athleteId,issuedAt===undefined?new Date().toISOString():new Date(issuedAt).toISOString()],
  });
  return r.rows.length > 0;
}
export async function changeAthleteCredentials(accountId:string,athleteId:string,currentPassword:string,changes:{username:string|null;password:string|null}){
 await initializeDatabase();const account=await database().execute({sql:'SELECT username,password_salt,password_hash FROM athlete_accounts WHERE id=? AND athlete_id=? AND disabled_at IS NULL',args:[accountId,athleteId]});const row=account.rows[0];if(!row)return null;const actual=await passwordDigest(currentPassword,Buffer.from(String(row.password_salt),'base64url'));const expected=Buffer.from(String(row.password_hash),'base64url');if(actual.length!==expected.length||!timingSafeEqual(actual,expected))return false;const username=changes.username?.normalize('NFKC').trim().toLowerCase()||String(row.username);if(username!==String(row.username).toLowerCase()){const taken=await database().execute({sql:'SELECT 1 FROM athlete_accounts WHERE username=? COLLATE NOCASE AND id<>?',args:[username,accountId]});if(taken.rows.length)throw new AthleteAccountConflict('Este usuário já está em uso.');}const stamp=new Date().toISOString();if(changes.password){const salt=randomBytes(16),hash=await passwordDigest(changes.password,salt);await database().execute({sql:'UPDATE athlete_accounts SET username=?,password_salt=?,password_hash=?,password_changed_at=?,updated_at=? WHERE id=? AND athlete_id=?',args:[username,salt.toString('base64url'),hash.toString('base64url'),stamp,stamp,accountId,athleteId]});return {username,passwordChanged:true,issuedAt:Date.now()};}await database().execute({sql:'UPDATE athlete_accounts SET username=?,updated_at=? WHERE id=? AND athlete_id=?',args:[username,stamp,accountId,athleteId]});return {username,passwordChanged:false,issuedAt:Date.now()};
}
export async function setAthleteGarminKey(athleteId: string, key: string) {
  await ensureAthletes();
  const encrypted = encryptApiKey(key);
  const r = await database().execute({
    sql: "UPDATE athletes SET garmin_api_key_encrypted=?,key_last4=?,updated_at=? WHERE id=? AND demo=0",
    args: [encrypted, key.slice(-4), new Date().toISOString(), athleteId],
  });
  if (!r.rowsAffected) throw new Error("Perfil de atleta não encontrado.");
  return `Conectado (••••${key.slice(-4)})`;
}
export async function removeAthleteGarminKey(athleteId: string) {
  await ensureAthletes();
  const stamp = new Date().toISOString();
  await database().batch(
    [
      {
        sql: "UPDATE athletes SET garmin_api_key_encrypted=NULL,key_last4=NULL,updated_at=? WHERE id=? AND demo=0",
        args: [stamp, athleteId],
      },
      {
        sql: "INSERT INTO app_migrations(key,completed_at) SELECT 'personal-api-key-import-v1',? WHERE ?='guilherme' ON CONFLICT(key) DO NOTHING",
        args: [stamp, athleteId],
      },
    ],
    "write",
  );
}
export async function updateAthleteRace(
  athleteId: string,
  race: {
    name: string | null;
    date: string | null;
    distanceKm: number | null;
    paceMinPerKm: number | null;
  },
) {
  await ensureAthletes();
  const previous = await database().execute({
    sql: "SELECT nome,prova_alvo_nome,prova_alvo_data,prova_alvo_distancia_km,prova_alvo_pace_objetivo,demo FROM athletes WHERE id=?",
    args: [athleteId],
  });
  const old = previous.rows[0];
  if (!old || Boolean(old.demo))
    throw new Error("Perfil de atleta não encontrado.");
  const name = race.name?.trim() || "";
  const changed =
    String(old.prova_alvo_nome || "") !== name ||
    String(old.prova_alvo_data || "") !== (race.date || "") ||
    Number(old.prova_alvo_distancia_km || 0) !== Number(race.distanceKm || 0) ||
    Number(old.prova_alvo_pace_objetivo || 0) !==
      Number(race.paceMinPerKm || 0);
  const stamp = new Date().toISOString();
  const statements: { sql: string; args: (string | number | null)[] }[] = [
    {
      sql: "UPDATE athletes SET prova_alvo_nome=?,prova_alvo_data=?,prova_alvo_distancia_km=?,prova_alvo_pace_objetivo=?,updated_at=? WHERE id=? AND demo=0",
      args: [
        name,
        race.date,
        race.distanceKm,
        race.paceMinPerKm,
        stamp,
        athleteId,
      ],
    },
  ];
  if (changed) {
    const title = name
      ? `Prova informada: ${name}`
      : "Prova-alvo atualizada pelo atleta";
    const body = `${String(old.nome)} atualizou os dados da prova-alvo${race.date ? ` para ${race.date}` : ""}.`;
    statements.push({
      sql: "INSERT INTO coach_notifications(id,athlete_id,kind,title,body,payload_json,created_at,read_at) VALUES(?,?,'race.updated',?,?,?, ?,NULL)",
      args: [
        randomUUID(),
        athleteId,
        title,
        body,
        JSON.stringify({
          raceName: name || null,
          raceDate: race.date,
          raceDistanceKm: race.distanceKm,
          targetPaceMinPerKm: race.paceMinPerKm,
        }),
        stamp,
      ],
    });
  }
  await database().batch(statements, "write");
  return { updated: true, coachNotified: changed };
}
