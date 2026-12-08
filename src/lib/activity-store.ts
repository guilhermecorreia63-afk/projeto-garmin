import "server-only";
import { randomUUID } from "node:crypto";
import { database, initializeDatabase } from "./db";
import type { Activity } from "./types";
import type { TrainingBlock } from "./session-analysis";
import {
  decodeWorkoutEvidence,
  emptyWorkoutEvidence,
} from "./workout-evidence";
import type { WorkoutEvidence } from "./workout-analysis-types";

export type Provider = "garmin" | "strava";
export type NormalizedLap = {
  id?: string;
  index: number;
  startedAt?: string | null;
  distanceM?: number | null;
  elapsedS?: number | null;
  movingS?: number | null;
  pausedS?: number | null;
  elevationGainM?: number | null;
  averageHR?: number | null;
  maxHR?: number | null;
  cadence?: number | null;
  averagePower?: number | null;
};
export type NormalizedActivity = {
  provider: Provider;
  providerActivityId: string;
  name: string;
  sport: string;
  startedAt: string;
  distanceM: number;
  elapsedS: number;
  movingS?: number | null;
  pauseCount?: number | null;
  pausedS?: number | null;
  elevationGainM?: number | null;
  averageHR?: number | null;
  maxHR?: number | null;
  cadence?: number | null;
  strideLength?: number | null;
  averagePower?: number | null;
  aerobicEffect?: number | null;
  anaerobicEffect?: number | null;
  trainingLoad?: number | null;
  payload?: Record<string, unknown>;
  laps?: NormalizedLap[];
};
const nullable = (value: number | null | undefined) =>
  value == null || !Number.isFinite(value) ? null : value;
const sportClass = (value: string) =>
  /run|corrida/i.test(value)
    ? "run"
    : /ride|cycl|ciclismo|bike/i.test(value)
      ? "ride"
      : /swim|natacao|natação/i.test(value)
        ? "swim"
        : /weight|strength|força/i.test(value)
          ? "strength"
          : value.toLowerCase();
function mirror(
  a: {
    sport: string;
    started_at: string;
    distance_m: number;
    elapsed_s: number;
  },
  b: NormalizedActivity,
) {
  if (sportClass(a.sport) !== sportClass(b.sport)) return false;
  const time =
    Math.abs(Date.parse(a.started_at) - Date.parse(b.startedAt)) / 1000;
  const dist = Math.abs(a.distance_m - b.distanceM);
  const distanceLimit = Math.max(
    100,
    Math.max(a.distance_m, b.distanceM) * 0.01,
  );
  const duration = Math.abs(a.elapsed_s - b.elapsedS);
  const durationLimit = Math.max(120, Math.max(a.elapsed_s, b.elapsedS) * 0.03);
  return (
    Number.isFinite(time) &&
    time <= 120 &&
    dist <= distanceLimit &&
    duration <= durationLimit
  );
}

export async function importActivity(
  athleteId: string,
  input: NormalizedActivity,
): Promise<{ activityId: string; merged: boolean }> {
  if (
    !input.providerActivityId ||
    !Number.isFinite(Date.parse(input.startedAt)) ||
    !Number.isFinite(input.distanceM) ||
    !Number.isFinite(input.elapsedS)
  )
    throw new Error("Dados obrigatorios da atividade invalidos.");
  await initializeDatabase();
  const client = database();
  const original = await client.execute({
    sql: "SELECT a.*,s.source_json AS existing_source_json FROM activity_sources s JOIN activities a ON a.id=s.activity_id WHERE s.provider=? AND s.provider_activity_id=?",
    args: [input.provider, input.providerActivityId],
  });
  if (original.rows[0] && String(original.rows[0].athlete_id) !== athleteId)
    throw new Error("A atividade desta fonte já está associada a outro aluno.");
  const candidate = await client.execute({
    sql: `SELECT * FROM activities WHERE athlete_id=? AND ABS(strftime('%s',started_at)-strftime('%s',?)) <= 120`,
    args: [athleteId, input.startedAt],
  });
  let existing: (typeof candidate.rows)[number] | undefined = original.rows[0];
  for (const row of existing ? [] : candidate.rows) {
    const linked = await client.execute({
      sql: "SELECT provider FROM activity_sources WHERE activity_id=?",
      args: [row.id],
    });
    if (
      !linked.rows.some(
        (source) => String(source.provider) === input.provider,
      ) &&
      mirror(
        row as unknown as {
          sport: string;
          started_at: string;
          distance_m: number;
          elapsed_s: number;
        },
        input,
      )
    ) {
      existing = row;
      break;
    }
  }
  let merged =
    !!existing && String(existing.canonical_provider) !== input.provider;
  if (!existing) {
    const exact = await client.execute({
      sql: "SELECT * FROM activities WHERE athlete_id=? AND dedupe_key=?",
      args: [athleteId, `${input.provider}:${input.providerActivityId}`],
    });
    existing = exact.rows[0];
  }
  const id = existing ? String(existing.id) : randomUUID();
  const sourceProvider =
    existing && String(existing.canonical_provider) !== input.provider
      ? "merged"
      : input.provider;
  const canonical = existing
    ? String(existing.canonical_provider)
    : input.provider;
  const mergeNumber = (column: string, value: number | null | undefined) =>
    nullable(value) ??
    nullable(existing?.[column] as number | null | undefined);
  let previousPayload: Record<string, unknown> = {};
  try {
    if (original.rows[0]?.existing_source_json)
      previousPayload = JSON.parse(
        String(original.rows[0].existing_source_json),
      );
  } catch {}
  const previousEvidence = decodeWorkoutEvidence(
    previousPayload.workoutEvidence,
  );
  const incomingEvidence = decodeWorkoutEvidence(
    input.payload?.workoutEvidence,
  );
  const combined = incomingEvidence
    ? {
        ...incomingEvidence,
        lapOrigin:
          previousEvidence?.lapOrigin === "chronological" && !input.laps?.length
            ? ("chronological" as const)
            : incomingEvidence.lapOrigin,
        targets: incomingEvidence.targets.length
          ? incomingEvidence.targets
          : (previousEvidence?.targets ?? []),
        targetOrigin: incomingEvidence.targets.length
          ? incomingEvidence.targetOrigin
          : (previousEvidence?.targetOrigin ?? null),
        samples: incomingEvidence.samples.length
          ? incomingEvidence.samples
          : (previousEvidence?.samples ?? []),
      }
    : previousEvidence;
  const payload = {
    ...previousPayload,
    ...input.payload,
    ...(combined
      ? { workoutEvidence: combined }
      : input.laps?.length
        ? { workoutEvidence: emptyWorkoutEvidence("chronological") }
        : {}),
  };
  await client.execute({
    sql: `INSERT INTO activities(id,athlete_id,dedupe_key,name,sport,started_at,distance_m,elapsed_s,moving_s,pause_count,paused_s,elevation_gain_m,average_hr,max_hr,cadence,stride_length,average_power,aerobic_effect,anaerobic_effect,training_load,source_provider,canonical_provider,payload_json,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,datetime('now'),datetime('now'))
    ON CONFLICT(id) DO UPDATE SET source_provider=excluded.source_provider,name=CASE WHEN activities.name='' THEN excluded.name ELSE activities.name END,moving_s=COALESCE(activities.moving_s,excluded.moving_s),pause_count=COALESCE(activities.pause_count,excluded.pause_count),paused_s=COALESCE(activities.paused_s,excluded.paused_s),elevation_gain_m=COALESCE(activities.elevation_gain_m,excluded.elevation_gain_m),average_hr=COALESCE(activities.average_hr,excluded.average_hr),max_hr=COALESCE(activities.max_hr,excluded.max_hr),cadence=COALESCE(activities.cadence,excluded.cadence),stride_length=COALESCE(activities.stride_length,excluded.stride_length),average_power=COALESCE(activities.average_power,excluded.average_power),aerobic_effect=COALESCE(activities.aerobic_effect,excluded.aerobic_effect),anaerobic_effect=COALESCE(activities.anaerobic_effect,excluded.anaerobic_effect),training_load=COALESCE(activities.training_load,excluded.training_load),updated_at=datetime('now')`,
    args: [
      id,
      athleteId,
      existing
        ? String(existing.dedupe_key)
        : `${input.provider}:${input.providerActivityId}`,
      input.name,
      input.sport,
      input.startedAt,
      existing?.distance_m ?? input.distanceM,
      existing?.elapsed_s ?? input.elapsedS,
      mergeNumber("moving_s", input.movingS),
      mergeNumber("pause_count", input.pauseCount),
      mergeNumber("paused_s", input.pausedS),
      mergeNumber("elevation_gain_m", input.elevationGainM),
      mergeNumber("average_hr", input.averageHR),
      mergeNumber("max_hr", input.maxHR),
      mergeNumber("cadence", input.cadence),
      mergeNumber("stride_length", input.strideLength),
      mergeNumber("average_power", input.averagePower),
      mergeNumber("aerobic_effect", input.aerobicEffect),
      mergeNumber("anaerobic_effect", input.anaerobicEffect),
      mergeNumber("training_load", input.trainingLoad),
      sourceProvider,
      canonical,
      JSON.stringify(payload),
    ],
  });
  await client.execute({
    sql: "INSERT INTO activity_sources(id,activity_id,provider,provider_activity_id,source_json,created_at) VALUES(?,?,?,?,?,datetime('now')) ON CONFLICT(provider,provider_activity_id) DO UPDATE SET activity_id=excluded.activity_id,source_json=excluded.source_json",
    args: [
      randomUUID(),
      id,
      input.provider,
      input.providerActivityId,
      JSON.stringify(payload),
    ],
  });
  for (const lap of input.laps ?? [])
    await client.execute({
      sql: `INSERT INTO activity_laps(id,activity_id,provider,source_lap_id,lap_index,started_at,distance_m,elapsed_s,moving_s,paused_s,elevation_gain_m,average_hr,max_hr,cadence,average_power) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(activity_id,provider,lap_index) DO UPDATE SET started_at=excluded.started_at,distance_m=excluded.distance_m,elapsed_s=excluded.elapsed_s,moving_s=excluded.moving_s,paused_s=excluded.paused_s,elevation_gain_m=excluded.elevation_gain_m,average_hr=excluded.average_hr,max_hr=excluded.max_hr,cadence=excluded.cadence,average_power=excluded.average_power`,
      args: [
        randomUUID(),
        id,
        input.provider,
        lap.id ?? null,
        lap.index,
        lap.startedAt ?? null,
        nullable(lap.distanceM),
        nullable(lap.elapsedS),
        nullable(lap.movingS),
        nullable(lap.pausedS),
        nullable(lap.elevationGainM),
        nullable(lap.averageHR),
        nullable(lap.maxHR),
        nullable(lap.cadence),
        nullable(lap.averagePower),
      ],
    });
  return { activityId: id, merged };
}

export async function importGarminActivity(
  athleteId: string,
  activity: Activity,
) {
  const result = await importActivity(athleteId, {
    provider: "garmin",
    providerActivityId: activity.id,
    name: activity.name,
    sport: activity.type,
    startedAt: activity.start,
    distanceM: activity.distance,
    elapsedS: activity.elapsedTime ?? activity.duration,
    movingS: activity.movingTime,
    pauseCount: activity.pauseCount,
    pausedS: activity.pausedTime,
    elevationGainM: activity.elevationGain,
    averageHR: activity.averageHR,
    maxHR: activity.maxHR,
    cadence: activity.averageCadence ?? activity.cadence,
    strideLength: activity.strideLength,
    averagePower: activity.averagePower,
    aerobicEffect: activity.aerobicEffect,
    anaerobicEffect: activity.anaerobicEffect,
    trainingLoad: activity.load,
    payload: {
      zones: activity.zones,
      blocks: activity.blocks,
      workoutEvidence:
        activity.workoutEvidence ??
        emptyWorkoutEvidence(
          activity.blocks.length ? "aggregate" : "unavailable",
        ),
    },
  });
  if (activity.chronologicalLaps?.length)
    await replaceActivityLaps(
      athleteId,
      result.activityId,
      "garmin",
      activity.chronologicalLaps,
    );
  return result;
}

export function fromStravaActivity(
  raw: Record<string, unknown>,
): NormalizedActivity {
  const athlete = raw.athlete as Record<string, unknown> | undefined;
  if (
    raw.id == null ||
    typeof raw.type !== "string" ||
    typeof raw.start_date !== "string"
  )
    throw new Error("Payload Strava invalido.");
  const n = (key: string) =>
    typeof raw[key] === "number" && Number.isFinite(raw[key])
      ? (raw[key] as number)
      : null;
  return {
    provider: "strava",
    providerActivityId: String(raw.id),
    name: typeof raw.name === "string" ? raw.name : "Atividade Strava",
    sport: (raw.sport_type as string) || raw.type,
    startedAt: new Date(raw.start_date).toISOString(),
    distanceM: n("distance") ?? 0,
    elapsedS: n("elapsed_time") ?? 0,
    movingS: n("moving_time"),
    elevationGainM: n("total_elevation_gain"),
    averageHR: n("average_heartrate"),
    maxHR: n("max_heartrate"),
    cadence: n("average_cadence"),
    averagePower: n("average_watts"),
    strideLength: null,
    pauseCount: null,
    pausedS: null,
    payload: {
      external_id: raw.external_id,
      device_name: raw.device_name,
      gear_id: raw.gear_id,
      athlete_id: athlete?.id,
    },
  };
}

export async function replaceActivityLaps(
  athleteId: string,
  activityId: string,
  provider: Provider,
  laps: NormalizedLap[],
) {
  await initializeDatabase();
  const exists = await database().execute({
    sql: "SELECT id FROM activities WHERE id=? AND athlete_id=?",
    args: [activityId, athleteId],
  });
  if (!exists.rows.length) throw new Error("Atividade nao encontrada.");
  const batch: { sql: string; args: (string | number | null)[] }[] = [
    {
      sql: "DELETE FROM activity_laps WHERE activity_id=? AND provider=?",
      args: [activityId, provider],
    },
  ];
  for (const lap of laps)
    batch.push({
      sql: "INSERT INTO activity_laps(id,activity_id,provider,source_lap_id,lap_index,started_at,distance_m,elapsed_s,moving_s,paused_s,elevation_gain_m,average_hr,max_hr,cadence,average_power) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
      args: [
        randomUUID(),
        activityId,
        provider,
        lap.id ?? null,
        lap.index,
        lap.startedAt ?? null,
        nullable(lap.distanceM),
        nullable(lap.elapsedS),
        nullable(lap.movingS),
        nullable(lap.pausedS),
        nullable(lap.elevationGainM),
        nullable(lap.averageHR),
        nullable(lap.maxHR),
        nullable(lap.cadence),
        nullable(lap.averagePower),
      ],
    });
  await database().batch(batch, "write");
  const source = await database().execute({
    sql: "SELECT source_json FROM activity_sources WHERE activity_id=? AND provider=?",
    args: [activityId, provider],
  });
  if (source.rows[0]) {
    let payload: Record<string, unknown> = {};
    try {
      payload = JSON.parse(String(source.rows[0].source_json));
    } catch {}
    const evidence =
      decodeWorkoutEvidence(payload.workoutEvidence) ?? emptyWorkoutEvidence();
    await saveActivityEvidence(athleteId, activityId, provider, {
      ...evidence,
      lapOrigin: laps.length ? "chronological" : "unavailable",
    });
  }
}

export async function backfillSnapshotActivities() {
  await initializeDatabase();
  const marker = await database().execute({
    sql: "SELECT 1 FROM app_migrations WHERE key='normalized-activity-backfill-v1'",
  });
  if (marker.rows.length) return;
  const snapshots = await database().execute(
    "SELECT athlete_id,value FROM athlete_snapshots",
  );
  for (const row of snapshots.rows) {
    let snapshot: { athlete?: { activities?: Activity[] } };
    try {
      snapshot = JSON.parse(String(row.value));
    } catch {
      continue;
    }
    for (const a of snapshot.athlete?.activities ?? []) {
      if (
        a.sourceProvider === "demo" ||
        String(row.athlete_id).startsWith("demo-")
      )
        continue;
      try {
        await importGarminActivity(String(row.athlete_id), a);
      } catch {
        /* Legacy snapshots remain intact for repair on a later import. */
      }
    }
  }
  await database().execute({
    sql: "INSERT INTO app_migrations(key,completed_at) VALUES('normalized-activity-backfill-v1',datetime('now')) ON CONFLICT(key) DO NOTHING",
  });
}

export async function listNormalizedActivities(
  athleteId: string,
  limit = 100,
  offset = 0,
  activityId?: string,
) {
  await initializeDatabase();
  const safeLimit = Math.max(1, Math.min(200, Math.floor(limit))),
    safeOffset = Math.max(0, Math.floor(offset));
  const rows = await database().execute({
    sql: "SELECT * FROM activities WHERE athlete_id=? AND (? IS NULL OR id=?) ORDER BY started_at DESC LIMIT ? OFFSET ?",
    args: [
      athleteId,
      activityId ?? null,
      activityId ?? null,
      safeLimit,
      safeOffset,
    ],
  });
  return Promise.all(
    rows.rows.map(async (row) => {
      const laps = await database().execute({
        sql: "SELECT * FROM activity_laps WHERE activity_id=? ORDER BY lap_index",
        args: [row.id],
      });
      const sources = await database().execute({
        sql: "SELECT provider,provider_activity_id,source_json FROM activity_sources WHERE activity_id=? ORDER BY provider",
        args: [row.id],
      });
      const sourceEvidence = sources.rows.map((source) => {
        let payload: Record<string, unknown> = {};
        try {
          payload = JSON.parse(String(source.source_json));
        } catch {}
        const provider = String(source.provider);
        const evidence =
          decodeWorkoutEvidence(payload.workoutEvidence) ??
          emptyWorkoutEvidence(
            provider === "strava"
              ? "chronological"
              : Array.isArray(payload.blocks) && payload.blocks.length
                ? "aggregate"
                : "unavailable",
          );
        return { provider, evidence };
      });
      const candidates = sourceEvidence.filter(
        (source) =>
          source.evidence.lapOrigin === "chronological" &&
          laps.rows.some((lap) => lap.provider === source.provider),
      );
      candidates.sort((a, b) => {
        const quality = (provider: string) =>
          laps.rows
            .filter((lap) => lap.provider === provider)
            .reduce(
              (sum, lap) =>
                sum +
                (lap.started_at ? 2 : 0) +
                (lap.average_hr !== null ? 1 : 0) +
                1,
              0,
            );
        return (
          quality(b.provider) - quality(a.provider) ||
          a.provider.localeCompare(b.provider)
        );
      });
      const chosen =
        candidates[0] ??
        sourceEvidence.find(
          (source) => source.provider === String(row.canonical_provider),
        ) ??
        sourceEvidence[0];
      const lapProvider = candidates[0]?.provider ?? null;
      const selectedRows = lapProvider
        ? laps.rows.filter((lap) => lap.provider === lapProvider)
        : [];
      const targetSource =
        sourceEvidence.find(
          (source) =>
            source.provider === lapProvider && source.evidence.targets.length,
        ) ?? sourceEvidence.find((source) => source.evidence.targets.length);
      let evidence: WorkoutEvidence = {
        ...(chosen?.evidence ?? emptyWorkoutEvidence()),
        lapOrigin: lapProvider
          ? "chronological"
          : chosen?.evidence.lapOrigin === "aggregate"
            ? "aggregate"
            : "unavailable",
      };
      if (targetSource) {
        const same = targetSource.provider === lapProvider || !lapProvider;
        evidence = {
          ...evidence,
          targetOrigin: targetSource.evidence.targetOrigin,
          targets: targetSource.evidence.targets.map((target) =>
            same
              ? target
              : {
                  ...target,
                  lapIndex: null,
                  lapIndices: undefined,
                  startOffsetS: null,
                  endOffsetS: null,
                },
          ),
          samples: same ? targetSource.evidence.samples : evidence.samples,
          warnings: [
            ...new Set([
              ...evidence.warnings,
              ...targetSource.evidence.warnings,
              ...(!same
                ? [
                    "Alvos e parciais vieram de fontes diferentes; não foram associados automaticamente por número.",
                  ]
                : []),
            ]),
          ],
        };
      }
      return {
        id: String(row.id),
        athleteId: String(row.athlete_id),
        name: String(row.name),
        sport: String(row.sport),
        startedAt: String(row.started_at),
        distanceM: Number(row.distance_m),
        elapsedS: Number(row.elapsed_s),
        movingS: row.moving_s == null ? null : Number(row.moving_s),
        pauseCount: row.pause_count == null ? null : Number(row.pause_count),
        pausedS: row.paused_s == null ? null : Number(row.paused_s),
        elevationGainM:
          row.elevation_gain_m == null ? null : Number(row.elevation_gain_m),
        averageHR: row.average_hr == null ? null : Number(row.average_hr),
        maxHR: row.max_hr == null ? null : Number(row.max_hr),
        cadence: row.cadence == null ? null : Number(row.cadence),
        strideLength:
          row.stride_length == null ? null : Number(row.stride_length),
        averagePower:
          row.average_power == null ? null : Number(row.average_power),
        aerobicEffect:
          row.aerobic_effect == null ? null : Number(row.aerobic_effect),
        anaerobicEffect:
          row.anaerobic_effect == null ? null : Number(row.anaerobic_effect),
        trainingLoad:
          row.training_load == null ? null : Number(row.training_load),
        lapProvider,
        workoutEvidence: evidence,
        sources: sources.rows.map((s) => ({
          provider: String(s.provider),
          id: String(s.provider_activity_id),
        })),
        laps: selectedRows.map((l) => ({
          id: String(l.id),
          index: Number(l.lap_index),
          startedAt: l.started_at == null ? null : String(l.started_at),
          distanceM: l.distance_m == null ? null : Number(l.distance_m),
          elapsedS: l.elapsed_s == null ? null : Number(l.elapsed_s),
          movingS: l.moving_s == null ? null : Number(l.moving_s),
          pausedS: l.paused_s == null ? null : Number(l.paused_s),
          elevationGainM:
            l.elevation_gain_m == null ? null : Number(l.elevation_gain_m),
          averageHR: l.average_hr == null ? null : Number(l.average_hr),
          maxHR: l.max_hr == null ? null : Number(l.max_hr),
          cadence: l.cadence == null ? null : Number(l.cadence),
          averagePower:
            l.average_power == null ? null : Number(l.average_power),
        })),
      };
    }),
  );
}

export async function getNormalizedActivity(
  athleteId: string,
  activityId: string,
) {
  return (
    (await listNormalizedActivities(athleteId, 1, 0, activityId))[0] ?? null
  );
}

export async function saveActivityEvidence(
  athleteId: string,
  activityId: string,
  provider: Provider,
  evidence: WorkoutEvidence,
  fetchedAt?: string,
) {
  await initializeDatabase();
  const safe = decodeWorkoutEvidence(evidence);
  if (!safe) throw new Error("Referência de treino inválida.");
  const row = await database().execute({
    sql: "SELECT s.id,s.source_json FROM activity_sources s JOIN activities a ON a.id=s.activity_id WHERE a.id=? AND a.athlete_id=? AND s.provider=?",
    args: [activityId, athleteId, provider],
  });
  if (!row.rows[0]) throw new Error("Atividade não encontrada.");
  let payload: Record<string, unknown> = {};
  try {
    payload = JSON.parse(String(row.rows[0].source_json));
  } catch {}
  await database().execute({
    sql: "UPDATE activity_sources SET source_json=? WHERE id=?",
    args: [
      JSON.stringify({
        ...payload,
        workoutEvidence: safe,
        ...(fetchedAt ? { workoutFetchedAt: fetchedAt } : {}),
      }),
      row.rows[0].id,
    ],
  });
}

export async function readProviderConnection(
  athleteId: string,
  provider: Provider,
) {
  await initializeDatabase();
  const result = await database().execute({
    sql: "SELECT id FROM provider_connections WHERE athlete_id=? AND provider=? AND status='active'",
    args: [athleteId, provider],
  });
  return result.rows[0] ? String(result.rows[0].id) : null;
}

export async function listProviderStatuses(athleteId: string) {
  await initializeDatabase();
  const result = await database().execute({
    sql: "SELECT provider,status,updated_at FROM provider_connections WHERE athlete_id=? ORDER BY provider",
    args: [athleteId],
  });
  return result.rows.map((row) => ({
    provider: String(row.provider),
    connected: String(row.status) === "active",
    status: String(row.status),
    updatedAt: String(row.updated_at),
  }));
}

export async function saveTrainingSession(
  athleteId: string,
  session: {
    date: string;
    modality: string;
    title?: string;
    notes?: string;
    blocks: Omit<import("./session-analysis").TrainingBlock, "id">[];
  },
) {
  await initializeDatabase();
  const id = randomUUID();
  const client = database();
  const existing = await client.execute({
    sql: "SELECT id FROM training_sessions WHERE athlete_id=? AND scheduled_date=?",
    args: [athleteId, session.date],
  });
  const sessionId = existing.rows[0] ? String(existing.rows[0].id) : id;
  const statements: { sql: string; args: (string | number | null)[] }[] = [
    {
      sql: `INSERT INTO training_sessions(id,athlete_id,scheduled_date,modality,title,status,notes,created_at,updated_at) VALUES(?,?,?,?,?,'scheduled',?,datetime('now'),datetime('now')) ON CONFLICT(athlete_id,scheduled_date) DO UPDATE SET modality=excluded.modality,title=excluded.title,notes=excluded.notes,updated_at=datetime('now')`,
      args: [
        sessionId,
        athleteId,
        session.date,
        session.modality,
        session.title ?? "",
        session.notes ?? "",
      ],
    },
    {
      sql: "DELETE FROM training_blocks WHERE training_session_id=?",
      args: [sessionId],
    },
  ];
  session.blocks.forEach((block, index) =>
    statements.push({
      sql: "INSERT INTO training_blocks(id,training_session_id,position,block_type,label,target_distance_m,target_duration_s,pace_min_s_per_km,pace_max_s_per_km,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,datetime('now'),datetime('now'))",
      args: [
        randomUUID(),
        sessionId,
        block.position ?? index + 1,
        block.type,
        block.label,
        block.targetDistanceM,
        block.targetDurationS,
        block.targetPaceMinSPerKm,
        block.targetPaceMaxSPerKm,
      ],
    }),
  );
  await client.batch(statements, "write");
  return sessionId;
}

export async function listTrainingSessions(
  athleteId: string,
  startDate?: string,
  endDate?: string,
) {
  await initializeDatabase();
  const rows = await database().execute({
    sql: "SELECT * FROM training_sessions WHERE athlete_id=? AND (? IS NULL OR scheduled_date>=?) AND (? IS NULL OR scheduled_date<=?) ORDER BY scheduled_date DESC LIMIT 120",
    args: [
      athleteId,
      startDate ?? null,
      startDate ?? null,
      endDate ?? null,
      endDate ?? null,
    ],
  });
  return Promise.all(
    rows.rows.map(async (row) => {
      const blocks = await database().execute({
        sql: "SELECT * FROM training_blocks WHERE training_session_id=? ORDER BY position",
        args: [row.id],
      });
      return {
        id: String(row.id),
        date: String(row.scheduled_date),
        modality: String(row.modality),
        title: String(row.title),
        status: String(row.status),
        notes: String(row.notes),
        blocks: blocks.rows.map((b) => ({
          id: String(b.id),
          position: Number(b.position),
          type: String(b.block_type) as TrainingBlock["type"],
          label: String(b.label),
          targetDistanceM:
            b.target_distance_m == null ? null : Number(b.target_distance_m),
          targetDurationS:
            b.target_duration_s == null ? null : Number(b.target_duration_s),
          targetPaceMinSPerKm:
            b.pace_min_s_per_km == null ? null : Number(b.pace_min_s_per_km),
          targetPaceMaxSPerKm:
            b.pace_max_s_per_km == null ? null : Number(b.pace_max_s_per_km),
        })),
      };
    }),
  );
}

export async function matchActivityToSession(
  athleteId: string,
  sessionId: string,
  activityId: string,
) {
  await initializeDatabase();
  const [session, activity] = await Promise.all([
    database().execute({
      sql: "SELECT id FROM training_sessions WHERE id=? AND athlete_id=?",
      args: [sessionId, athleteId],
    }),
    database().execute({
      sql: "SELECT id FROM activities WHERE id=? AND athlete_id=?",
      args: [activityId, athleteId],
    }),
  ]);
  if (!session.rows.length || !activity.rows.length)
    throw new Error("Sessao ou atividade nao encontrada para este atleta.");
  const blocks = await database().execute({
    sql: "SELECT id FROM training_blocks WHERE training_session_id=? ORDER BY position",
    args: [sessionId],
  });
  const laps = await database().execute({
    sql: "SELECT id FROM activity_laps WHERE activity_id=? ORDER BY lap_index",
    args: [activityId],
  });
  await database().execute({
    sql: "DELETE FROM activity_block_matches WHERE activity_id=?",
    args: [activityId],
  });
  for (let i = 0; i < blocks.rows.length; i++) {
    const lap = laps.rows[i];
    await database().execute({
      sql: "INSERT INTO activity_block_matches(id,training_block_id,activity_id,lap_ids_json,matched_by,updated_at) VALUES(?,?,?,? ,'position',datetime('now')) ON CONFLICT(training_block_id) DO UPDATE SET activity_id=excluded.activity_id,lap_ids_json=excluded.lap_ids_json,matched_by=excluded.matched_by,updated_at=datetime('now')",
      args: [
        randomUUID(),
        blocks.rows[i].id,
        activityId,
        JSON.stringify(lap ? [String(lap.id)] : []),
      ],
    });
  }
}
