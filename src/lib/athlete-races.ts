import "server-only";
import { randomUUID } from "node:crypto";
import { database, initializeDatabase } from "./db";
export type AthleteRace = {
  id: string;
  athleteId: string;
  name: string;
  date: string;
  distanceKm: number | null;
  paceMinPerKm: number | null;
  status: "planned" | "completed" | "cancelled";
  isPrimary: boolean;
  source: string;
  createdAt: string;
  updatedAt: string;
};
export type RaceInput = {
  name: string;
  date: string;
  distanceKm: number | null;
  paceMinPerKm: number | null;
  isPrimary: boolean;
};
function map(row: Record<string, string | number | null>): AthleteRace {
  return {
    id: String(row.id),
    athleteId: String(row.athlete_id),
    name: String(row.name),
    date: String(row.race_date),
    distanceKm: row.distance_km == null ? null : Number(row.distance_km),
    paceMinPerKm:
      row.target_pace_min_per_km == null
        ? null
        : Number(row.target_pace_min_per_km),
    status: String(row.status) as AthleteRace["status"],
    isPrimary: Number(row.is_primary) === 1,
    source: String(row.source),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}
async function ensureLegacyRace(athleteId: string) {
  const result = await database().execute({
    sql: "SELECT prova_alvo_nome,prova_alvo_data,prova_alvo_distancia_km,prova_alvo_pace_objetivo FROM athletes WHERE id=? AND demo=0",
    args: [athleteId],
  });
  const row = result.rows[0];
  if (!row) return;
  const name = String(row.prova_alvo_nome || "").trim(),
    date = row.prova_alvo_data == null ? null : String(row.prova_alvo_data),
    stamp = new Date().toISOString();
  const legacy = await database().execute({
    sql: "SELECT id FROM athlete_races WHERE athlete_id=? AND source='legacy' LIMIT 1",
    args: [athleteId],
  });
  const userPrimary = await database().execute({
    sql: "SELECT 1 FROM athlete_races WHERE athlete_id=? AND source<>'legacy' AND status='planned' AND is_primary=1",
    args: [athleteId],
  });
  if (userPrimary.rows.length) return;
  if (!name || !date) {
    if (legacy.rows[0])
      await database().execute({
        sql: "UPDATE athlete_races SET status='cancelled',is_primary=0,updated_at=? WHERE id=? AND status='planned'",
        args: [stamp, legacy.rows[0].id],
      });
    return;
  }
  if (legacy.rows[0]) {
    await database().execute({
      sql: "UPDATE athlete_races SET name=?,race_date=?,distance_km=?,target_pace_min_per_km=?,status='planned',updated_at=? WHERE id=?",
      args: [
        name,
        date,
        row.prova_alvo_distancia_km == null
          ? null
          : Number(row.prova_alvo_distancia_km),
        row.prova_alvo_pace_objetivo == null
          ? null
          : Number(row.prova_alvo_pace_objetivo),
        stamp,
        legacy.rows[0].id,
      ],
    });
    return;
  }
  const primary = await database().execute({
    sql: "SELECT 1 FROM athlete_races WHERE athlete_id=? AND status='planned' AND is_primary=1",
    args: [athleteId],
  });
  await database().execute({
    sql: "INSERT INTO athlete_races(id,athlete_id,name,race_date,distance_km,target_pace_min_per_km,status,is_primary,source,created_at,updated_at) VALUES(?,?,?,?,?,?,'planned',?,'legacy',?,?) ON CONFLICT(athlete_id,race_date,name) DO NOTHING",
    args: [
      randomUUID(),
      athleteId,
      name,
      date,
      row.prova_alvo_distancia_km == null
        ? null
        : Number(row.prova_alvo_distancia_km),
      row.prova_alvo_pace_objetivo == null
        ? null
        : Number(row.prova_alvo_pace_objetivo),
      primary.rows.length ? 0 : 1,
      stamp,
      stamp,
    ],
  });
}
export async function listAthleteRaces(
  athleteId: string,
  includeCancelled = false,
) {
  await initializeDatabase();
  await ensureLegacyRace(athleteId);
  const rows = await database().execute({
    sql: `SELECT * FROM athlete_races WHERE athlete_id=? ${includeCancelled ? "" : "AND status<>'cancelled'"} ORDER BY CASE WHEN status='planned' THEN 0 ELSE 1 END,is_primary DESC,race_date,id`,
    args: [athleteId],
  });
  return rows.rows.map((row) =>
    map(row as unknown as Record<string, string | number | null>),
  );
}
export async function saveAthleteRace(
  athleteId: string,
  input: RaceInput,
  raceId?: string,
  source: "athlete" | "coach" = "athlete",
) {
  await initializeDatabase();
  const profile = await database().execute({
    sql: "SELECT nome,demo FROM athletes WHERE id=?",
    args: [athleteId],
  });
  if (!profile.rows[0] || Boolean(profile.rows[0].demo)) return null;
  const prior = raceId
    ? await database().execute({
        sql: "SELECT * FROM athlete_races WHERE id=? AND athlete_id=? AND status<>'cancelled'",
        args: [raceId, athleteId],
      })
    : { rows: [] };
  if (raceId && !prior.rows[0]) return null;
  const existingPrimary = await database().execute({
    sql: "SELECT id FROM athlete_races WHERE athlete_id=? AND status='planned' AND is_primary=1 AND (? IS NULL OR id<>?) LIMIT 1",
    args: [athleteId, raceId ?? null, raceId ?? null],
  });
  const id = raceId ?? randomUUID();
  const primary = Boolean(
    input.isPrimary ||
    (!existingPrimary.rows.length &&
      (!raceId || Number(prior.rows[0].is_primary) === 1)),
  );
  const stamp = new Date().toISOString();
  const old = prior.rows[0];
  const changed =
    !old ||
    String(old.name) !== input.name ||
    String(old.race_date) !== input.date ||
    Number(old.distance_km || 0) !== Number(input.distanceKm || 0) ||
    Number(old.target_pace_min_per_km || 0) !==
      Number(input.paceMinPerKm || 0) ||
    Number(old.is_primary || 0) !== (primary ? 1 : 0);
  const statements: { sql: string; args: (string | number | null)[] }[] = [];
  if (primary)
    statements.push({
      sql: "UPDATE athlete_races SET is_primary=0,updated_at=? WHERE athlete_id=? AND status='planned' AND id<>?",
      args: [stamp, athleteId, id],
    });
  if (raceId)
    statements.push({
      sql: "UPDATE athlete_races SET name=?,race_date=?,distance_km=?,target_pace_min_per_km=?,status='planned',is_primary=?,source=?,updated_at=? WHERE id=? AND athlete_id=?",
      args: [
        input.name,
        input.date,
        input.distanceKm,
        input.paceMinPerKm,
        primary ? 1 : 0,
        source,
        stamp,
        id,
        athleteId,
      ],
    });
  else
    statements.push({
      sql: "INSERT INTO athlete_races(id,athlete_id,name,race_date,distance_km,target_pace_min_per_km,status,is_primary,source,created_at,updated_at) VALUES(?,?,?,?,?,?,'planned',?,?,?,?)",
      args: [
        id,
        athleteId,
        input.name,
        input.date,
        input.distanceKm,
        input.paceMinPerKm,
        primary ? 1 : 0,
        source,
        stamp,
        stamp,
      ],
    });
  if (primary)
    statements.push({
      sql: "UPDATE athletes SET prova_alvo_nome=?,prova_alvo_data=?,prova_alvo_distancia_km=?,prova_alvo_pace_objetivo=?,updated_at=? WHERE id=?",
      args: [
        input.name,
        input.date,
        input.distanceKm,
        input.paceMinPerKm,
        stamp,
        athleteId,
      ],
    });
  if (source === "athlete" && changed) {
    const title = old
      ? `Prova atualizada: ${input.name}`
      : `Nova prova informada: ${input.name}`;
    const body = `${String(profile.rows[0].nome)} ${old ? "atualizou" : "adicionou"} ${input.name}${input.date ? ` para ${input.date}` : ""}.`;
    statements.push({
      sql: "INSERT INTO coach_notifications(id,athlete_id,kind,title,body,payload_json,created_at,read_at) VALUES(?,?,'race.updated',?,?,?, ?,NULL)",
      args: [
        randomUUID(),
        athleteId,
        title,
        body,
        JSON.stringify({
          raceName: input.name,
          raceDate: input.date,
          raceDistanceKm: input.distanceKm,
          primary,
        }),
        stamp,
      ],
    });
  }
  try {
    await database().batch(statements, "write");
  } catch (error) {
    if (
      String((error as { code?: string })?.code || "")
        .toUpperCase()
        .includes("CONSTRAINT")
    )
      throw new Error("Já existe uma prova com este nome e data.");
    throw error;
  }
  return (
    (await listAthleteRaces(athleteId, true)).find((race) => race.id === id) ??
    null
  );
}
export async function cancelAthleteRace(
  athleteId: string,
  raceId: string,
  source: "athlete" | "coach" = "athlete",
) {
  await initializeDatabase();
  const result = await database().execute({
    sql: "SELECT r.*,a.nome FROM athlete_races r JOIN athletes a ON a.id=r.athlete_id WHERE r.id=? AND r.athlete_id=? AND r.status='planned' AND a.demo=0",
    args: [raceId, athleteId],
  });
  if (!result.rows[0]) return false;
  const race = result.rows[0];
  const stamp = new Date().toISOString();
  const statements: { sql: string; args: (string | number | null)[] }[] = [
    {
      sql: "UPDATE athlete_races SET status='cancelled',is_primary=0,updated_at=? WHERE id=? AND athlete_id=?",
      args: [stamp, raceId, athleteId],
    },
  ];
  if (Number(race.is_primary) === 1) {
    statements.push({
      sql: "UPDATE athlete_races SET is_primary=1,updated_at=? WHERE id=(SELECT id FROM athlete_races WHERE athlete_id=? AND status='planned' ORDER BY race_date,id LIMIT 1)",
      args: [stamp, athleteId],
    });
    statements.push({
      sql: "UPDATE athletes SET prova_alvo_nome=COALESCE((SELECT name FROM athlete_races WHERE athlete_id=? AND status='planned' AND is_primary=1 LIMIT 1),''),prova_alvo_data=(SELECT race_date FROM athlete_races WHERE athlete_id=? AND status='planned' AND is_primary=1 LIMIT 1),prova_alvo_distancia_km=(SELECT distance_km FROM athlete_races WHERE athlete_id=? AND status='planned' AND is_primary=1 LIMIT 1),prova_alvo_pace_objetivo=(SELECT target_pace_min_per_km FROM athlete_races WHERE athlete_id=? AND status='planned' AND is_primary=1 LIMIT 1),updated_at=? WHERE id=?",
      args: [athleteId, athleteId, athleteId, athleteId, stamp, athleteId],
    });
  }
  if (source === "athlete")
    statements.push({
      sql: "INSERT INTO coach_notifications(id,athlete_id,kind,title,body,payload_json,created_at,read_at) VALUES(?,?,'race.cancelled',?,?,?, ?,NULL)",
      args: [
        randomUUID(),
        athleteId,
        "Prova removida pelo atleta",
        `${String(race.nome)} removeu ${String(race.name)} do seu calendário.`,
        JSON.stringify({
          raceName: String(race.name),
          raceDate: String(race.race_date),
        }),
        stamp,
      ],
    });
  await database().batch(statements, "write");
  return true;
}
