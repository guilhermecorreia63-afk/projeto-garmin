import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { decryptApiKey, encryptApiKey } from "../crypto";
import {
  database,
  ensureAthletes,
  getAthlete,
  initializeDatabase,
} from "../db";

const STRAVA_AUTHORIZE = "https://www.strava.com/oauth/authorize";
const STRAVA_TOKEN = "https://www.strava.com/oauth/token";
const SCOPES = "activity:read_all";
const timeoutMs = 10_000;

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error("Configuração Strava incompleta.");
  return value;
}

function secretForState(): string {
  return process.env.STRAVA_CLIENT_SECRET || required("ENCRYPTION_SECRET");
}

export function stravaAuthorizeUrl(
  athleteId: string,
  nonce = randomBytes(24).toString("base64url"),
) {
  const payload = Buffer.from(
    JSON.stringify({ athleteId, nonce, issued: Date.now() }),
  ).toString("base64url");
  const signature = createHmac("sha256", secretForState())
    .update(payload)
    .digest("base64url");
  const url = new URL(STRAVA_AUTHORIZE);
  url.search = new URLSearchParams({
    client_id: required("STRAVA_CLIENT_ID"),
    redirect_uri: stravaRedirectUri(),
    response_type: "code",
    approval_prompt: "auto",
    scope: SCOPES,
    state: `${payload}.${signature}`,
  }).toString();
  return { url: url.toString(), state: `${payload}.${signature}` };
}

export function stravaRedirectUri(): string {
  const uri = new URL(required("STRAVA_REDIRECT_URI"));
  if (
    uri.protocol !== "https:" &&
    !(
      uri.protocol === "http:" &&
      ["localhost", "127.0.0.1", "[::1]"].includes(uri.hostname)
    )
  )
    throw new Error("STRAVA_REDIRECT_URI inválida.");
  return uri.toString();
}

export function verifyStravaState(
  state: string,
  signedCookie: string,
): string | null {
  if (!state || !signedCookie || state !== signedCookie) return null;
  const [payload, signature, extra] = state.split(".");
  if (!payload || !signature || extra) return null;
  const expected = createHmac("sha256", secretForState())
    .update(payload)
    .digest();
  let received: Buffer;
  try {
    received = Buffer.from(signature, "base64url");
  } catch {
    return null;
  }
  if (
    received.length !== expected.length ||
    !timingSafeEqual(received, expected)
  )
    return null;
  try {
    const data = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8"),
    ) as { athleteId?: unknown; issued?: unknown };
    if (
      typeof data.athleteId !== "string" ||
      typeof data.issued !== "number" ||
      Date.now() - data.issued > 10 * 60_000 ||
      data.issued > Date.now() + 30_000
    )
      return null;
    return data.athleteId;
  } catch {
    return null;
  }
}

async function stravaFetch(url: string, init: RequestInit): Promise<Response> {
  return fetch(url, {
    ...init,
    signal: AbortSignal.timeout(timeoutMs),
    cache: "no-store",
  });
}

export async function exchangeStravaCode(
  code: string,
  athleteId: string,
): Promise<void> {
  const response = await stravaFetch(STRAVA_TOKEN, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: required("STRAVA_CLIENT_ID"),
      client_secret: required("STRAVA_CLIENT_SECRET"),
      code,
      grant_type: "authorization_code",
    }),
  });
  if (!response.ok) throw new Error("Falha ao conectar com a Strava.");
  const data = (await response.json()) as {
    access_token?: unknown;
    refresh_token?: unknown;
    expires_at?: unknown;
    scope?: unknown;
    athlete?: { id?: unknown };
  };
  if (
    typeof data.access_token !== "string" ||
    data.access_token.length < 16 ||
    typeof data.refresh_token !== "string" ||
    data.refresh_token.length < 16 ||
    typeof data.expires_at !== "number" ||
    typeof data.athlete?.id !== "number"
  )
    throw new Error("Resposta inválida da Strava.");
  const scopes =
    typeof data.scope === "string"
      ? data.scope
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      : [];
  if (!scopes.includes("activity:read_all"))
    throw new Error("A Strava não concedeu o escopo necessário.");
  await ensureAthletes();
  if (!(await getAthlete(athleteId))) throw new Error("Atleta não encontrado.");
  await initializeDatabase();
  await database().execute({
    sql: `INSERT INTO provider_connections (id,athlete_id,provider,external_athlete_id,access_token_encrypted,refresh_token_encrypted,expires_at,scopes,status,created_at,updated_at)
      VALUES (lower(hex(randomblob(16))),?,'strava',?,?,?,?,?,'active',datetime('now'),datetime('now'))
      ON CONFLICT(athlete_id,provider) DO UPDATE SET external_athlete_id=excluded.external_athlete_id,access_token_encrypted=excluded.access_token_encrypted,refresh_token_encrypted=excluded.refresh_token_encrypted,expires_at=excluded.expires_at,scopes=excluded.scopes,status='active',updated_at=datetime('now')`,
    args: [
      athleteId,
      String(data.athlete.id),
      encryptApiKey(data.access_token),
      encryptApiKey(data.refresh_token),
      data.expires_at,
      JSON.stringify(scopes),
    ],
  });
}

export async function stravaGet(
  connectionId: string,
  path: string,
): Promise<unknown> {
  if (!/^\/api\/v3\/[A-Za-z0-9_/?=&.-]+$/.test(path))
    throw new Error("Recurso Strava inválido.");
  await initializeDatabase();
  const result = await database().execute({
    sql: "SELECT * FROM provider_connections WHERE id=? AND provider='strava' AND status='active'",
    args: [connectionId],
  });
  const row = result.rows[0];
  if (!row) throw new Error("Conexão Strava não encontrada.");
  const scopes = JSON.parse(String(row.scopes)) as string[];
  if (!scopes.includes("activity:read_all"))
    throw new Error("Escopo Strava ausente.");
  let access = decryptApiKey(String(row.access_token_encrypted));
  if (Number(row.expires_at) <= Math.floor(Date.now() / 1000) + 60) {
    const response = await stravaFetch(STRAVA_TOKEN, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: required("STRAVA_CLIENT_ID"),
        client_secret: required("STRAVA_CLIENT_SECRET"),
        refresh_token: decryptApiKey(String(row.refresh_token_encrypted)),
        grant_type: "refresh_token",
      }),
    });
    if (!response.ok) throw new Error("Falha ao renovar a conexão Strava.");
    const refreshed = (await response.json()) as {
      access_token?: unknown;
      refresh_token?: unknown;
      expires_at?: unknown;
    };
    if (
      typeof refreshed.access_token !== "string" ||
      refreshed.access_token.length < 16 ||
      typeof refreshed.refresh_token !== "string" ||
      typeof refreshed.expires_at !== "number"
    )
      throw new Error("Resposta inválida da Strava.");
    access = refreshed.access_token;
    await database().execute({
      sql: "UPDATE provider_connections SET access_token_encrypted=?,refresh_token_encrypted=?,expires_at=?,updated_at=datetime('now') WHERE id=?",
      args: [
        encryptApiKey(access),
        encryptApiKey(refreshed.refresh_token),
        refreshed.expires_at,
        connectionId,
      ],
    });
  }
  const response = await stravaFetch(`https://www.strava.com${path}`, {
    headers: { Authorization: `Bearer ${access}` },
  });
  if (!response.ok) throw new Error("Falha ao consultar a Strava.");
  return response.json();
}

export async function storeStravaWebhook(
  payload: Record<string, unknown>,
): Promise<void> {
  await initializeDatabase();
  const eventKey = createHmac("sha256", required("STRAVA_CLIENT_SECRET"))
    .update(JSON.stringify(payload))
    .digest("hex");
  await database().execute({
    sql: "INSERT INTO webhook_events (id,provider,event_key,payload_json,status,created_at) VALUES (lower(hex(randomblob(16))),'strava',?,?,'received',datetime('now')) ON CONFLICT(provider,event_key) DO NOTHING",
    args: [eventKey, JSON.stringify(payload)],
  });
}

export function safeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}
