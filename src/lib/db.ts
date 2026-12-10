import "server-only";
import { createClient, type Client } from "@libsql/client";
import { randomUUID } from "node:crypto";
import type { Athlete } from "./types";
import type {
  AthleteInput,
  AthleteProfile,
  ConsultationNote,
  ManagedAthlete,
  PhysiologicalAlert,
  Schedule,
} from "./management-types";
import { demoAthletes } from "./demo";
import { encryptApiKey, decryptApiKey } from "./crypto";
import { defaultSchedule } from "./attendance";
import { dayKey, shiftDay } from "./dates";

export type Snapshot = {
  athlete: Athlete;
  lastSync: string | null;
  errors: string[];
  coverageStart: string | null;
  coverageEnd: string | null;
};
let client: Client | undefined;
let ready: Promise<void> | undefined;
let athletesReady: Promise<void> | undefined;
export function database() {
  if (!client) {
    const url =
      process.env.TURSO_DATABASE_URL ||
      process.env.TURSO_URL ||
      process.env.CORREIOS_TURSO_URL ||
      "file:coachpulse.db";
    if (process.env.VERCEL && url.startsWith("file:"))
      throw new Error("Configure um banco Turso remoto antes do deploy.");
    client = createClient({
      url,
      authToken:
        process.env.TURSO_AUTH_TOKEN ||
        process.env.TURSO_TOKEN ||
        process.env.CORREIOS_TURSO_TOKEN ||
        undefined,
    });
  }
  return client;
}

export async function initializeDatabase() {
  if (!ready)
    ready = (async () => {
      await database().batch(
        [
          "CREATE TABLE IF NOT EXISTS app_state (key TEXT PRIMARY KEY, value TEXT NOT NULL)",
          "CREATE TABLE IF NOT EXISTS sync_lock (id INTEGER PRIMARY KEY CHECK (id = 1), expires INTEGER NOT NULL)",
          "CREATE TABLE IF NOT EXISTS athletes (id TEXT PRIMARY KEY, nome TEXT NOT NULL, email TEXT NOT NULL DEFAULT '', telefone_whatsapp TEXT NOT NULL DEFAULT '', nivel TEXT NOT NULL DEFAULT 'Iniciante', garmin_api_key_encrypted TEXT, dias_treino_prescritos TEXT NOT NULL, prova_alvo_nome TEXT NOT NULL DEFAULT '', prova_alvo_data TEXT, prova_alvo_distancia_km REAL, prova_alvo_pace_objetivo REAL, notas_coach TEXT NOT NULL DEFAULT '', demo INTEGER NOT NULL DEFAULT 0, principal INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, key_last4 TEXT)",
          "CREATE TABLE IF NOT EXISTS athlete_snapshots (athlete_id TEXT PRIMARY KEY REFERENCES athletes(id) ON DELETE CASCADE, value TEXT NOT NULL)",
          "CREATE TABLE IF NOT EXISTS athlete_sync_lock (athlete_id TEXT PRIMARY KEY REFERENCES athletes(id) ON DELETE CASCADE, expires INTEGER NOT NULL)",
          "CREATE TABLE IF NOT EXISTS consultation_notes (id TEXT PRIMARY KEY, athlete_id TEXT NOT NULL REFERENCES athletes(id) ON DELETE CASCADE, text TEXT NOT NULL, created_at TEXT NOT NULL)",
          "CREATE TABLE IF NOT EXISTS physiological_alerts (id TEXT PRIMARY KEY, athlete_id TEXT NOT NULL REFERENCES athletes(id) ON DELETE CASCADE, date TEXT NOT NULL, kind TEXT NOT NULL, title TEXT NOT NULL, detail TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(athlete_id,date,kind))",
          "CREATE TABLE IF NOT EXISTS athlete_goals (id TEXT PRIMARY KEY, athlete_id TEXT NOT NULL REFERENCES athletes(id) ON DELETE CASCADE, title TEXT NOT NULL, goal_type TEXT NOT NULL CHECK(goal_type IN ('distance','frequency','race')), start_date TEXT NOT NULL, end_date TEXT NOT NULL, target_distance_m REAL, target_sessions_per_week INTEGER NOT NULL DEFAULT 4 CHECK(target_sessions_per_week BETWEEN 1 AND 14), race_name TEXT, race_date TEXT, race_distance_m REAL, target_pace_s_per_km REAL, status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','archived')), created_at TEXT NOT NULL, updated_at TEXT NOT NULL)",
          "CREATE TABLE IF NOT EXISTS athlete_races (id TEXT PRIMARY KEY, athlete_id TEXT NOT NULL REFERENCES athletes(id) ON DELETE CASCADE, name TEXT NOT NULL, race_date TEXT NOT NULL, distance_km REAL, target_pace_min_per_km REAL, status TEXT NOT NULL DEFAULT 'planned' CHECK(status IN ('planned','completed','cancelled')), is_primary INTEGER NOT NULL DEFAULT 0, source TEXT NOT NULL DEFAULT 'athlete', created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(athlete_id,race_date,name))",
          "CREATE TABLE IF NOT EXISTS athlete_accounts (id TEXT PRIMARY KEY, athlete_id TEXT NOT NULL UNIQUE REFERENCES athletes(id) ON DELETE CASCADE, username TEXT NOT NULL COLLATE NOCASE UNIQUE, password_salt TEXT NOT NULL, password_hash TEXT NOT NULL, password_changed_at TEXT, disabled_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, last_login_at TEXT)",
          "CREATE TABLE IF NOT EXISTS coach_notifications (id TEXT PRIMARY KEY, athlete_id TEXT NOT NULL REFERENCES athletes(id) ON DELETE CASCADE, kind TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL, payload_json TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL, read_at TEXT)",
          "CREATE INDEX IF NOT EXISTS idx_coach_notifications_unread ON coach_notifications(read_at,created_at)",
          "CREATE INDEX IF NOT EXISTS idx_athlete_goals_period ON athlete_goals(athlete_id,status,start_date,end_date)",
          "CREATE INDEX IF NOT EXISTS idx_athlete_races_upcoming ON athlete_races(athlete_id,status,race_date)",
          "CREATE TABLE IF NOT EXISTS app_migrations (key TEXT PRIMARY KEY, completed_at TEXT NOT NULL)",
          "CREATE TABLE IF NOT EXISTS provider_connections (id TEXT PRIMARY KEY, athlete_id TEXT NOT NULL REFERENCES athletes(id) ON DELETE CASCADE, provider TEXT NOT NULL CHECK(provider IN ('garmin','strava')), external_athlete_id TEXT, access_token_encrypted TEXT, refresh_token_encrypted TEXT, expires_at INTEGER, scopes TEXT NOT NULL DEFAULT '[]', status TEXT NOT NULL DEFAULT 'active', created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(athlete_id,provider))",
          "CREATE TABLE IF NOT EXISTS activities (id TEXT PRIMARY KEY, athlete_id TEXT NOT NULL REFERENCES athletes(id) ON DELETE CASCADE, dedupe_key TEXT NOT NULL, name TEXT NOT NULL, sport TEXT NOT NULL, started_at TEXT NOT NULL, distance_m REAL NOT NULL DEFAULT 0, elapsed_s REAL NOT NULL DEFAULT 0, moving_s REAL, pause_count INTEGER, paused_s REAL, elevation_gain_m REAL, average_hr REAL, max_hr REAL, cadence REAL, stride_length REAL, average_power REAL, aerobic_effect REAL, anaerobic_effect REAL, training_load REAL, source_provider TEXT NOT NULL, canonical_provider TEXT NOT NULL, payload_json TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(athlete_id,dedupe_key))",
          "CREATE TABLE IF NOT EXISTS activity_sources (id TEXT PRIMARY KEY, activity_id TEXT NOT NULL REFERENCES activities(id) ON DELETE CASCADE, provider TEXT NOT NULL CHECK(provider IN ('garmin','strava')), provider_activity_id TEXT NOT NULL, source_json TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL, UNIQUE(provider,provider_activity_id))",
          "CREATE TABLE IF NOT EXISTS activity_laps (id TEXT PRIMARY KEY, activity_id TEXT NOT NULL REFERENCES activities(id) ON DELETE CASCADE, provider TEXT NOT NULL, source_lap_id TEXT, lap_index INTEGER NOT NULL, started_at TEXT, distance_m REAL, elapsed_s REAL, moving_s REAL, paused_s REAL, elevation_gain_m REAL, average_hr REAL, max_hr REAL, cadence REAL, average_power REAL, UNIQUE(activity_id,provider,lap_index))",
          "CREATE TABLE IF NOT EXISTS training_sessions (id TEXT PRIMARY KEY, athlete_id TEXT NOT NULL REFERENCES athletes(id) ON DELETE CASCADE, scheduled_date TEXT NOT NULL, modality TEXT NOT NULL, title TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'scheduled', notes TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(athlete_id,scheduled_date))",
          "CREATE TABLE IF NOT EXISTS training_blocks (id TEXT PRIMARY KEY, training_session_id TEXT NOT NULL REFERENCES training_sessions(id) ON DELETE CASCADE, position INTEGER NOT NULL, block_type TEXT NOT NULL, label TEXT NOT NULL DEFAULT '', target_distance_m REAL, target_duration_s REAL, pace_min_s_per_km REAL, pace_max_s_per_km REAL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(training_session_id,position))",
          "CREATE TABLE IF NOT EXISTS activity_block_matches (id TEXT PRIMARY KEY, training_block_id TEXT NOT NULL REFERENCES training_blocks(id) ON DELETE CASCADE, activity_id TEXT NOT NULL REFERENCES activities(id) ON DELETE CASCADE, lap_ids_json TEXT NOT NULL DEFAULT '[]', actual_distance_m REAL, actual_duration_s REAL, actual_pace_s_per_km REAL, target_status TEXT, matched_by TEXT NOT NULL DEFAULT 'position', updated_at TEXT NOT NULL, UNIQUE(training_block_id))",
          "CREATE TABLE IF NOT EXISTS athlete_access_links (id TEXT PRIMARY KEY, athlete_id TEXT NOT NULL REFERENCES athletes(id) ON DELETE CASCADE, token_hash TEXT NOT NULL UNIQUE, expires_at TEXT NOT NULL, revoked_at TEXT, scopes TEXT NOT NULL DEFAULT '[\"training:read\"]', created_at TEXT NOT NULL)",
          "CREATE TABLE IF NOT EXISTS message_queue (id TEXT PRIMARY KEY, athlete_id TEXT NOT NULL REFERENCES athletes(id) ON DELETE CASCADE, activity_id TEXT REFERENCES activities(id) ON DELETE SET NULL, message_type TEXT NOT NULL, body TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','approved','opened','sent','failed')), approved_by TEXT, approved_at TEXT, attempt_count INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)",
          "CREATE TABLE IF NOT EXISTS audit_events (id TEXT PRIMARY KEY, athlete_id TEXT REFERENCES athletes(id) ON DELETE SET NULL, actor TEXT NOT NULL, action TEXT NOT NULL, entity_type TEXT NOT NULL, entity_id TEXT, details_json TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL)",
          "CREATE TABLE IF NOT EXISTS webhook_events (id TEXT PRIMARY KEY, provider TEXT NOT NULL, event_key TEXT NOT NULL, payload_json TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'received', created_at TEXT NOT NULL, UNIQUE(provider,event_key))",
          "CREATE INDEX IF NOT EXISTS idx_activities_athlete_date ON activities(athlete_id,started_at)",
          "CREATE INDEX IF NOT EXISTS idx_activity_sources_activity ON activity_sources(activity_id)",
          "CREATE INDEX IF NOT EXISTS idx_activity_laps_activity_order ON activity_laps(activity_id,lap_index)",
          "CREATE INDEX IF NOT EXISTS idx_training_sessions_athlete_date ON training_sessions(athlete_id,scheduled_date)",
          "CREATE INDEX IF NOT EXISTS idx_messages_queue_status_date ON message_queue(status,created_at)",
        ],
        "write",
      );
      const accountColumns = await database().execute(
        "PRAGMA table_info(athlete_accounts)",
      );
      if (
        !accountColumns.rows.some(
          (row) => String(row.name) === "password_changed_at",
        )
      ) {
        try {
          await database().execute(
            "ALTER TABLE athlete_accounts ADD COLUMN password_changed_at TEXT",
          );
        } catch (error) {
          const current = await database().execute(
            "PRAGMA table_info(athlete_accounts)",
          );
          if (
            !current.rows.some(
              (row) => String(row.name) === "password_changed_at",
            )
          )
            throw error;
        }
      }
      const info = await database().execute("PRAGMA table_info(athletes)");
      const names = new Set(info.rows.map((row) => String(row.name)));
      for (const [oldName, newName] of [
        ["data", "prova_alvo_data"],
        ["distancia_km", "prova_alvo_distancia_km"],
        ["pace_objetivo", "prova_alvo_pace_objetivo"],
      ]) {
        if (names.has(oldName) && !names.has(newName)) {
          try {
            await database().execute(
              `ALTER TABLE athletes RENAME COLUMN ${oldName} TO ${newName}`,
            );
          } catch (error) {
            const current = await database().execute(
              "PRAGMA table_info(athletes)",
            );
            if (!current.rows.some((row) => String(row.name) === newName))
              throw error;
          }
        }
      }
      const legacyRaces = await database().execute(
        "SELECT id,prova_alvo_nome,prova_alvo_data,prova_alvo_distancia_km,prova_alvo_pace_objetivo FROM athletes WHERE demo=0 AND prova_alvo_nome<>'' AND prova_alvo_data IS NOT NULL",
      );
      for (const race of legacyRaces.rows) {
        await database().execute({
          sql: "INSERT INTO athlete_races(id,athlete_id,name,race_date,distance_km,target_pace_min_per_km,status,is_primary,source,created_at,updated_at) VALUES(?,?,?,?,?,?,'planned',1,'legacy',datetime('now'),datetime('now')) ON CONFLICT(athlete_id,race_date,name) DO NOTHING",
          args: [
            randomUUID(),
            String(race.id),
            String(race.prova_alvo_nome),
            String(race.prova_alvo_data),
            race.prova_alvo_distancia_km == null
              ? null
              : Number(race.prova_alvo_distancia_km),
            race.prova_alvo_pace_objetivo == null
              ? null
              : Number(race.prova_alvo_pace_objetivo),
          ],
        });
      }
    })().catch((error) => {
      ready = undefined;
      throw error;
    });
  await ready;
}

export function emptySnapshot(id = "guilherme", name = "Guilherme"): Snapshot {
  return {
    athlete: {
      id,
      name,
      profile: "Atleta laboratorio",
      demo: false,
      activities: [],
      health: [],
    },
    lastSync: null,
    errors: [],
    coverageStart: null,
    coverageEnd: null,
  };
}
export async function readSnapshot(athleteId = "guilherme"): Promise<Snapshot> {
  await initializeDatabase();
  const stored = await database().execute({
    sql: "SELECT value FROM athlete_snapshots WHERE athlete_id = ?",
    args: [athleteId],
  });
  if (stored.rows[0])
    return JSON.parse(String(stored.rows[0].value)) as Snapshot;
  if (athleteId !== "guilherme") return emptySnapshot(athleteId, athleteId);
  const legacy = await database().execute({
    sql: "SELECT value FROM app_state WHERE key = ?",
    args: ["snapshot"],
  });
  return legacy.rows[0]
    ? (JSON.parse(String(legacy.rows[0].value)) as Snapshot)
    : emptySnapshot();
}
export async function saveSnapshot(
  snapshot: Snapshot,
  athleteId = "guilherme",
) {
  await initializeDatabase();
  await database().execute({
    sql: "INSERT INTO athlete_snapshots (athlete_id,value) VALUES (?,?) ON CONFLICT(athlete_id) DO UPDATE SET value=excluded.value",
    args: [athleteId, JSON.stringify(snapshot)],
  });
}
export async function acquireSyncLock(athleteId = "guilherme") {
  await initializeDatabase();
  const r = await database().execute({
    sql: "INSERT INTO athlete_sync_lock (athlete_id,expires) VALUES (?,?) ON CONFLICT(athlete_id) DO UPDATE SET expires=excluded.expires WHERE athlete_sync_lock.expires < ?",
    args: [athleteId, Date.now() + 240000, Date.now()],
  });
  return r.rowsAffected > 0;
}
export async function releaseSyncLock(athleteId = "guilherme") {
  await initializeDatabase();
  await database().execute({
    sql: "DELETE FROM athlete_sync_lock WHERE athlete_id=?",
    args: [athleteId],
  });
}
export async function readLastAttempt(
  athleteId = "guilherme",
): Promise<number> {
  await initializeDatabase();
  const key = `lastAttempt:${athleteId}`;
  const r = await database().execute({
    sql: "SELECT value FROM app_state WHERE key=?",
    args: [key],
  });
  if (!r.rows[0] && athleteId === "guilherme") {
    const legacy = await database().execute({
      sql: "SELECT value FROM app_state WHERE key=?",
      args: ["lastAttempt"],
    });
    return Number(legacy.rows[0]?.value || 0);
  }
  return Number(r.rows[0]?.value || 0);
}
export async function recordAttempt(athleteId = "guilherme") {
  await initializeDatabase();
  await database().execute({
    sql: "INSERT INTO app_state (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
    args: [`lastAttempt:${athleteId}`, String(Date.now())],
  });
}

const now = () => new Date().toISOString();
function defaultInput(effectiveFrom?: string): AthleteInput {
  return {
    name: "",
    email: "",
    whatsapp: "",
    level: "Iniciante",
    schedule: defaultSchedule(effectiveFrom),
    raceName: "",
    raceDate: null,
    raceDistanceKm: null,
    racePace: null,
    coachNotes: "",
  };
}
const columns =
  "id,nome,email,telefone_whatsapp,nivel,dias_treino_prescritos,prova_alvo_nome,prova_alvo_data,prova_alvo_distancia_km,prova_alvo_pace_objetivo,notas_coach,demo,principal,created_at,updated_at,key_last4";
function toProfile(r: Record<string, unknown>): AthleteProfile {
  const last4 = r.key_last4 ? String(r.key_last4) : null;
  return {
    id: String(r.id),
    name: String(r.nome),
    email: String(r.email),
    whatsapp: String(r.telefone_whatsapp),
    level: String(r.nivel) as AthleteInput["level"],
    schedule: JSON.parse(String(r.dias_treino_prescritos)) as Schedule,
    raceName: String(r.prova_alvo_nome),
    raceDate: r.prova_alvo_data == null ? null : String(r.prova_alvo_data),
    raceDistanceKm:
      r.prova_alvo_distancia_km == null
        ? null
        : Number(r.prova_alvo_distancia_km),
    racePace:
      r.prova_alvo_pace_objetivo == null
        ? null
        : Number(r.prova_alvo_pace_objetivo),
    coachNotes: String(r.notas_coach),
    demo: Boolean(r.demo),
    principal: Boolean(r.principal),
    connected: Boolean(last4),
    connectionLabel: last4 ? `Conectado (••••${last4})` : "Desconectado",
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}
async function insertAthlete(
  id: string,
  input: AthleteInput,
  demo = false,
  principal = false,
) {
  const key = input.apiKey,
    ts = now();
  await database().execute({
    sql: "INSERT INTO athletes (id,nome,email,telefone_whatsapp,nivel,dias_treino_prescritos,prova_alvo_nome,prova_alvo_data,prova_alvo_distancia_km,prova_alvo_pace_objetivo,notas_coach,demo,principal,created_at,updated_at,garmin_api_key_encrypted,key_last4) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
    args: [
      id,
      input.name,
      input.email,
      input.whatsapp,
      input.level,
      JSON.stringify(input.schedule),
      input.raceName,
      input.raceDate,
      input.raceDistanceKm,
      input.racePace,
      input.coachNotes,
      demo ? 1 : 0,
      principal ? 1 : 0,
      ts,
      ts,
      key ? encryptApiKey(key) : null,
      key ? key.slice(-4) : null,
    ],
  });
}

export async function ensureAthletes(): Promise<void> {
  if (!athletesReady)
    athletesReady = bootstrapAthletes().catch((error) => {
      athletesReady = undefined;
      throw error;
    });
  await athletesReady;
}
async function bootstrapAthletes(): Promise<void> {
  await initializeDatabase();
  const statements: {
    sql: string;
    args?: (string | number | null | Uint8Array)[];
  }[] = [];
  const principal = {
    ...defaultInput(shiftDay(dayKey(new Date()), -13)),
    name: "Guilherme — Atleta Principal",
  };
  const principalValues = [
    "guilherme",
    principal.name,
    "",
    "",
    "Iniciante",
    JSON.stringify(principal.schedule),
    "",
    null,
    null,
    null,
    "",
    0,
    1,
    now(),
    now(),
    null,
    null,
  ];
  statements.push({
    sql: "INSERT INTO athletes (id,nome,email,telefone_whatsapp,nivel,dias_treino_prescritos,prova_alvo_nome,prova_alvo_data,prova_alvo_distancia_km,prova_alvo_pace_objetivo,notas_coach,demo,principal,created_at,updated_at,garmin_api_key_encrypted,key_last4) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING",
    args: principalValues,
  });
  statements.push({
    sql: "INSERT INTO athlete_snapshots (athlete_id,value) SELECT 'guilherme',value FROM app_state WHERE key='snapshot' ON CONFLICT(athlete_id) DO NOTHING",
  });
  statements.push({
    sql: "INSERT INTO app_migrations (key,completed_at) VALUES ('legacy-snapshot-guilherme-v1',?) ON CONFLICT(key) DO NOTHING",
    args: [now()],
  });
  const garminKey =
    process.env.GARMIN_PERSONAL_API_KEY || process.env.garmin_token;
  if (garminKey) {
    statements.push({
      sql: "UPDATE athletes SET garmin_api_key_encrypted=?,key_last4=?,updated_at=? WHERE id='guilherme' AND garmin_api_key_encrypted IS NULL AND NOT EXISTS (SELECT 1 FROM app_migrations WHERE key='personal-api-key-import-v1')",
      args: [encryptApiKey(garminKey), garminKey.slice(-4), now()],
    });
    statements.push({
      sql: "INSERT INTO app_migrations (key,completed_at) VALUES ('personal-api-key-import-v1',?) ON CONFLICT(key) DO NOTHING",
      args: [now()],
    });
  }
  for (const [i, a] of demoAthletes().entries()) {
    const input = {
      ...defaultInput(a.coverageStart ?? undefined),
      name: a.name,
      level: (i === 0
        ? "Iniciante"
        : i === 1
          ? "Intermediário"
          : "Avançado") as AthleteInput["level"],
    };
    const values = [
      a.id,
      input.name,
      "",
      "",
      input.level,
      JSON.stringify(input.schedule),
      "",
      null,
      null,
      null,
      "",
      1,
      0,
      now(),
      now(),
      null,
      null,
    ];
    statements.push({
      sql: "INSERT INTO athletes (id,nome,email,telefone_whatsapp,nivel,dias_treino_prescritos,prova_alvo_nome,prova_alvo_data,prova_alvo_distancia_km,prova_alvo_pace_objetivo,notas_coach,demo,principal,created_at,updated_at,garmin_api_key_encrypted,key_last4) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING",
      args: values,
    });
    const snapshot: Snapshot = {
      athlete: a,
      lastSync: null,
      errors: [],
      coverageStart: a.coverageStart ?? null,
      coverageEnd: a.coverageEnd ?? null,
    };
    statements.push({
      sql: "INSERT INTO athlete_snapshots (athlete_id,value) SELECT ?,? WHERE EXISTS (SELECT 1 FROM athletes WHERE id=?) ON CONFLICT(athlete_id) DO NOTHING",
      args: [a.id, JSON.stringify(snapshot), a.id],
    });
  }
  await database().batch(statements, "write");
  const { backfillSnapshotActivities } = await import("./activity-store");
  await backfillSnapshotActivities();
}
export async function listAthletes(): Promise<AthleteProfile[]> {
  await ensureAthletes();
  const r = await database().execute(
    `SELECT ${columns} FROM athletes ORDER BY principal DESC,demo ASC,nome`,
  );
  return r.rows.map((x) => toProfile(x as Record<string, unknown>));
}
export async function createAthlete(
  input: AthleteInput,
): Promise<AthleteProfile> {
  await ensureAthletes();
  const id = randomUUID();
  await insertAthlete(id, input);
  return (await listAthletes()).find((x) => x.id === id)!;
}
export async function updateAthlete(
  id: string,
  input: AthleteInput,
): Promise<AthleteProfile | null> {
  await ensureAthletes();
  const r = await database().execute({
    sql: "SELECT demo FROM athletes WHERE id=?",
    args: [id],
  });
  if (!r.rows[0]) return null;
  if (Boolean(r.rows[0].demo))
    throw new Error("Atletas de demonstração são somente leitura.");
  const fields = [
    input.name,
    input.email,
    input.whatsapp,
    input.level,
    JSON.stringify(input.schedule),
    input.raceName,
    input.raceDate,
    input.raceDistanceKm,
    input.racePace,
    input.coachNotes,
    now(),
    id,
  ];
  if (input.clearApiKey) {
    await database().batch(
      [
        {
          sql: "UPDATE athletes SET nome=?,email=?,telefone_whatsapp=?,nivel=?,dias_treino_prescritos=?,prova_alvo_nome=?,prova_alvo_data=?,prova_alvo_distancia_km=?,prova_alvo_pace_objetivo=?,notas_coach=?,garmin_api_key_encrypted=NULL,key_last4=NULL,updated_at=? WHERE id=?",
          args: fields,
        },
        ...(id === "guilherme"
          ? [
              {
                sql: "INSERT INTO app_migrations (key,completed_at) VALUES ('personal-api-key-import-v1',?) ON CONFLICT(key) DO NOTHING",
                args: [now()],
              },
            ]
          : []),
      ],
      "write",
    );
  } else if (input.apiKey !== undefined) {
    await database().execute({
      sql: "UPDATE athletes SET nome=?,email=?,telefone_whatsapp=?,nivel=?,dias_treino_prescritos=?,prova_alvo_nome=?,prova_alvo_data=?,prova_alvo_distancia_km=?,prova_alvo_pace_objetivo=?,notas_coach=?,garmin_api_key_encrypted=?,key_last4=?,updated_at=? WHERE id=?",
      args: [
        ...fields.slice(0, 10),
        encryptApiKey(input.apiKey),
        input.apiKey.slice(-4),
        ...fields.slice(10),
      ],
    });
  } else {
    await database().execute({
      sql: "UPDATE athletes SET nome=?,email=?,telefone_whatsapp=?,nivel=?,dias_treino_prescritos=?,prova_alvo_nome=?,prova_alvo_data=?,prova_alvo_distancia_km=?,prova_alvo_pace_objetivo=?,notas_coach=?,updated_at=? WHERE id=?",
      args: fields,
    });
  }
  return (await listAthletes()).find((x) => x.id === id) ?? null;
}
export async function getAthleteApiKey(id: string): Promise<string | null> {
  await ensureAthletes();
  const r = await database().execute({
    sql: "SELECT demo,garmin_api_key_encrypted FROM athletes WHERE id=?",
    args: [id],
  });
  if (
    !r.rows[0] ||
    Boolean(r.rows[0].demo) ||
    !r.rows[0].garmin_api_key_encrypted
  )
    return null;
  return decryptApiKey(String(r.rows[0].garmin_api_key_encrypted));
}
export async function getAthlete(id: string): Promise<ManagedAthlete | null> {
  await ensureAthletes();
  const r = await database().execute({
    sql: `SELECT ${columns} FROM athletes WHERE id=?`,
    args: [id],
  });
  if (!r.rows[0]) return null;
  const profile = toProfile(r.rows[0] as Record<string, unknown>);
  const snapshot = await readSnapshot(id);
  const notes = await database().execute({
    sql: "SELECT id,athlete_id,text,created_at FROM consultation_notes WHERE athlete_id=? ORDER BY created_at DESC",
    args: [id],
  });
  const alerts = await database().execute({
    sql: "SELECT id,athlete_id,date,kind,title,detail,created_at FROM physiological_alerts WHERE athlete_id=? ORDER BY date DESC",
    args: [id],
  });
  return {
    profile,
    athlete: {
      ...snapshot.athlete,
      id: profile.id,
      name: profile.name,
      profile: profile.demo ? snapshot.athlete.profile : profile.level,
      coverageStart: snapshot.coverageStart,
      coverageEnd: snapshot.coverageEnd,
    },
    notes: notes.rows.map((x) => ({
      id: String(x.id),
      athleteId: String(x.athlete_id),
      text: String(x.text),
      createdAt: String(x.created_at),
    })),
    alerts: alerts.rows.map((x) => ({
      id: String(x.id),
      athleteId: String(x.athlete_id),
      date: String(x.date),
      kind: String(x.kind),
      title: String(x.title),
      detail: String(x.detail),
      createdAt: String(x.created_at),
    })),
    lastSync: snapshot.lastSync,
    syncErrors: snapshot.errors,
  };
}
export async function addConsultationNote(
  id: string,
  text: string,
): Promise<ConsultationNote> {
  await ensureAthletes();
  const athlete = await database().execute({
    sql: "SELECT demo FROM athletes WHERE id=?",
    args: [id],
  });
  if (!athlete.rows[0] || Boolean(athlete.rows[0].demo))
    throw new Error(
      "Notas de atleta inexistente ou demonstração não são permitidas.",
    );
  const note = { id: randomUUID(), athleteId: id, text, createdAt: now() };
  await database().execute({
    sql: "INSERT INTO consultation_notes (id,athlete_id,text,created_at) VALUES (?,?,?,?)",
    args: [note.id, id, text, note.createdAt],
  });
  return note;
}
export async function savePhysiologicalAlerts(
  id: string,
  alerts: { date: string; kind: string; title: string; detail: string }[],
): Promise<void> {
  if (!alerts.length) return;
  await ensureAthletes();
  const athlete = await database().execute({
    sql: "SELECT id FROM athletes WHERE id=?",
    args: [id],
  });
  if (!athlete.rows[0]) throw new Error("Atleta inexistente.");
  await database().batch(
    alerts.map((a) => ({
      sql: "INSERT INTO physiological_alerts (id,athlete_id,date,kind,title,detail,created_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(athlete_id,date,kind) DO UPDATE SET title=excluded.title,detail=excluded.detail",
      args: [randomUUID(), id, a.date, a.kind, a.title, a.detail, now()],
    })),
    "write",
  );
}
