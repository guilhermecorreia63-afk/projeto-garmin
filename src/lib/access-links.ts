import "server-only";
import {
  createHash,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import { database, ensureAthletes, readSnapshot } from "./db";
import {
  listNormalizedActivities,
  listTrainingSessions,
} from "./activity-store";
import { analyzeBlocks } from "./session-analysis";
import { readWorkoutAnalysis } from "./workout-analysis-service";
import { getAthlete } from "./athletes";
import { listGoals } from "./goal-store";
import { listAthleteRaces } from "./athlete-races";

const now = () => new Date().toISOString();
export const hashAccessToken = (token: string) =>
  createHash("sha256").update(token).digest("hex");
export function validTokenPath(token: string) {
  return (
    token.length >= 40 && token.length <= 64 && /^[A-Za-z0-9_-]+$/.test(token)
  );
}
export function safeHashEqual(left: string, right: string) {
  const a = Buffer.from(left, "hex");
  const b = Buffer.from(right, "hex");
  return a.length === 32 && b.length === 32 && timingSafeEqual(a, b);
}

export async function createAccessLink(
  athleteId: string,
  scopes = ["profile", "activities", "health", "goals", "messages"],
  days = 30,
) {
  await ensureAthletes();
  const token = randomBytes(32).toString("base64url");
  const id = randomUUID();
  const createdAt = now();
  const expiresAt = new Date(Date.now() + days * 86400000).toISOString();
  await database().execute({
    sql: "INSERT INTO athlete_access_links (id,athlete_id,token_hash,expires_at,revoked_at,scopes,created_at) VALUES (?,?,?,?,NULL,?,?)",
    args: [
      id,
      athleteId,
      hashAccessToken(token),
      expiresAt,
      JSON.stringify(scopes),
      createdAt,
    ],
  });
  return { id, token, expiresAt, createdAt };
}

export async function revokeAccessLink(athleteId: string, id: string) {
  await ensureAthletes();
  const result = await database().execute({
    sql: "UPDATE athlete_access_links SET revoked_at=? WHERE id=? AND athlete_id=? AND revoked_at IS NULL",
    args: [now(), id, athleteId],
  });
  return result.rowsAffected > 0;
}

export async function listAccessLinks(athleteId: string) {
  await ensureAthletes();
  const result = await database().execute({
    sql: "SELECT id,expires_at,revoked_at,scopes,created_at FROM athlete_access_links WHERE athlete_id=? ORDER BY created_at DESC",
    args: [athleteId],
  });
  return result.rows.map((row) => ({
    id: String(row.id),
    expiresAt: String(row.expires_at),
    revokedAt: row.revoked_at == null ? null : String(row.revoked_at),
    scopes: JSON.parse(String(row.scopes)),
    createdAt: String(row.created_at),
  }));
}

export async function resolveAthleteAccess(token: string) {
  if (!validTokenPath(token)) return null;
  await ensureAthletes();
  const hash = hashAccessToken(token);
  const result = await database().execute({
    sql: "SELECT id,athlete_id,token_hash,expires_at,revoked_at,scopes FROM athlete_access_links WHERE token_hash=?",
    args: [hash],
  });
  const link = result.rows[0];
  if (
    !link ||
    !safeHashEqual(hash, String(link.token_hash)) ||
    link.revoked_at != null ||
    String(link.expires_at) <= now()
  )
    return null;
  const scopes = new Set(JSON.parse(String(link.scopes)) as string[]);
  const athleteId = String(link.athlete_id);
  return {
    athleteId,
    scopes,
    expiresAt: String(link.expires_at),
    linkId: String(link.id),
  };
}

export async function athleteWorkoutAnalysis(
  token: string,
  activityId: string,
) {
  const access = await resolveAthleteAccess(token);
  if (!access?.scopes.has("activities")) return null;
  return readWorkoutAnalysis(
    access.athleteId,
    activityId,
    access.scopes.has("health"),
  );
}

export async function athleteSessionWorkoutAnalysis(
  activityId: string,
  token: string,
) {
  return athleteWorkoutAnalysis(token, activityId);
}

export async function athleteView(token: string) {
  const access = await resolveAthleteAccess(token);
  if (!access) return null;
  return buildAthleteView(access.athleteId, access.scopes, false);
}

export async function athleteAccountView(athleteId: string) {
  const view = await buildAthleteView(
    athleteId,
    new Set(["profile", "activities", "health", "goals", "messages"]),
    true,
  );
  if (!view) return null;
  const account = await database().execute({
    sql: "SELECT username FROM athlete_accounts WHERE athlete_id=? AND disabled_at IS NULL",
    args: [athleteId],
  });
  return {
    ...view,
    account: account.rows[0]
      ? { username: String(account.rows[0].username) }
      : null,
  };
}

async function buildAthleteView(
  athleteId: string,
  scopes: Set<string>,
  account = false,
) {
  const profile = await database().execute({
    sql: "SELECT nome,nivel,prova_alvo_nome,prova_alvo_data,prova_alvo_distancia_km,prova_alvo_pace_objetivo,garmin_api_key_encrypted,key_last4 FROM athletes WHERE id=? AND demo=0",
    args: [athleteId],
  });
  if (!profile.rows[0]) return null;
  const athlete = profile.rows[0];
  const snapshot = await readSnapshot(athleteId);
  const races = await listAthleteRaces(athleteId);
  const featuredRace =
    races.find((race) => race.isPrimary && race.status === "planned") ??
    races.find((race) => race.status === "planned") ??
    races.find((race) => race.isPrimary) ??
    races[0];
  const activities = await listNormalizedActivities(athleteId, 60, 0);
  const sessions = scopes.has("activities")
    ? await listTrainingSessions(athleteId)
    : [];
  const sharedSessions = sessions.map((session) => {
    const matching = activities.find(
      (activity) => activity.startedAt.slice(0, 10) === session.date,
    );
    return {
      id: session.id,
      date: session.date,
      modality: session.modality,
      title: session.title,
      blocks: session.blocks.map(
        ({
          id,
          position,
          type,
          label,
          targetDistanceM,
          targetDurationS,
          targetPaceMinSPerKm,
          targetPaceMaxSPerKm,
        }) => ({
          id,
          position,
          type,
          label,
          targetDistanceM,
          targetDurationS,
          targetPaceMinSPerKm,
          targetPaceMaxSPerKm,
        }),
      ),
      comparison: matching
        ? analyzeBlocks(
            session.blocks,
            matching.laps.map((lap) => ({
              ...lap,
              averageCadence: lap.cadence,
            })),
          )
        : null,
    };
  });
  const managed = scopes.has("goals") ? await getAthlete(athleteId) : null;
  const sharedGoals =
    scopes.has("goals") && managed
      ? await listGoals(athleteId, managed.profile.schedule, new Date(), false)
      : [];
  return {
    lastSync: snapshot.lastSync,
    capabilities: {
      profile: scopes.has("profile"),
      activities: scopes.has("activities"),
      goals: scopes.has("goals"),
      messages: scopes.has("messages"),
      health: scopes.has("health"),
      raceWrite: account,
      garminWrite: account,
    },
    athlete: scopes.has("profile")
        ? {
            id:athleteId,
            name: String(athlete.nome),
          level: String(athlete.nivel),
          raceName: featuredRace?.name ?? String(athlete.prova_alvo_nome),
          raceDate:
            featuredRace?.date ??
            (athlete.prova_alvo_data == null
              ? null
              : String(athlete.prova_alvo_data)),
          raceDistanceKm:
            featuredRace?.distanceKm ??
            (athlete.prova_alvo_distancia_km == null
              ? null
              : Number(athlete.prova_alvo_distancia_km)),
          racePace:
            featuredRace?.paceMinPerKm ??
            (athlete.prova_alvo_pace_objetivo == null
              ? null
              : Number(athlete.prova_alvo_pace_objetivo)),
          garminConnected: athlete.garmin_api_key_encrypted !== null,
          garminConnectionLabel: athlete.garmin_api_key_encrypted
            ? `Conectado (••••${String(athlete.key_last4 || "")})`
            : "Desconectado",
        }
      : null,
    races: scopes.has("profile") ? races : [],
    activities: scopes.has("activities")
      ? activities.length
        ? activities.map(
            ({
              id,
              name,
              sport,
              startedAt,
              distanceM,
              elapsedS,
              movingS,
              elevationGainM,
              laps,
            }) => ({
              id,
              name,
              type: sport,
              start: startedAt,
              distance: distanceM,
              duration: elapsedS,
              movingTime: movingS,
              elevationGain: elevationGainM,
              laps: laps.map(({ index, distanceM, elapsedS }) => ({
                index,
                distanceM,
                elapsedS,
              })),
            }),
          )
        : snapshot.athlete.activities.map(
            ({ id, name, type, start, distance, duration }) => ({
              id,
              name,
              type,
              start,
              distance,
              duration,
            }),
          )
      : [],
    sessions: scopes.has("activities") ? sharedSessions : [],
    health: scopes.has("health")
      ? snapshot.athlete.health.map((row) => ({ ...row }))
      : [],
    goals: scopes.has("goals")
      ? sharedGoals.map((progress) => ({
          goal: {
            id: progress.goal.id,
            title: progress.goal.title,
            goalType: progress.goal.goalType,
            startDate: progress.goal.startDate,
            endDate: progress.goal.endDate,
            targetDistanceM: progress.goal.targetDistanceM,
            targetSessionsPerWeek: progress.goal.targetSessionsPerWeek,
            raceName: progress.goal.raceName,
            raceDate: progress.goal.raceDate,
            raceDistanceM: progress.goal.raceDistanceM,
            targetPaceSPerKm: progress.goal.targetPaceSPerKm,
            status: progress.goal.status,
          },
          actualDistanceM: progress.actualDistanceM,
          actualSessions: progress.actualSessions,
          progressPercent: progress.progressPercent,
          targetSessions: progress.targetSessions,
          remainingSessions: progress.remainingSessions,
          expectedDistanceM: progress.expectedDistanceM,
          distanceRemainingM: progress.distanceRemainingM,
          requiredMPerRemainingSession: progress.requiredMPerRemainingSession,
          expectedSessions: progress.expectedSessions,
          daysRemaining: progress.daysRemaining,
          daysElapsed: progress.daysElapsed,
          status: progress.status,
          deltaDistanceM: progress.deltaDistanceM,
          deltaSessions: progress.deltaSessions,
          raceDays: progress.raceDays,
          recentAveragePaceSPerKm: progress.recentAveragePaceSPerKm,
          points: progress.points,
          guidance: progress.guidance,
          seasonalNote: progress.seasonalNote,
        }))
      : [],
    feedback: scopes.has("messages")
      ? await (() =>
          database().execute({
            sql: "SELECT id,activity_id,message_type,body,status,created_at FROM message_queue WHERE athlete_id=? AND status IN ('approved','opened','sent') ORDER BY created_at DESC LIMIT 30",
            args: [athleteId],
          }))().then((result) =>
          result.rows.map((row) => ({
            id: String(row.id),
            activityId:
              row.activity_id === null ? null : String(row.activity_id),
            type: String(row.message_type),
            body: String(row.body),
            status: String(row.status) as "approved" | "opened" | "sent",
            createdAt: String(row.created_at),
          })),
        )
      : [],
  };
}
