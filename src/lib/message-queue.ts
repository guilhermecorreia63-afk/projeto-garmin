import "server-only";
import { randomUUID } from "node:crypto";
import { database, ensureAthletes, readSnapshot } from "./db";
import { listNormalizedActivities } from "./activity-store";

const now = () => new Date().toISOString();
const cleanActivity = (activity: {
  name: string;
  distance: number;
  duration: number;
}) =>
  `${activity.name}: ${activity.distance ? `${(activity.distance / 1000).toFixed(1)} km` : "treino"}${activity.duration ? ` em ${Math.round(activity.duration / 60)} min` : ""}`;

export async function createMessageDraft(
  athleteId: string,
  activityId?: string,
) {
  await ensureAthletes();
  const normalized = await listNormalizedActivities(athleteId, 100, 0);
  const imported = activityId
    ? normalized.find((item) => item.id === activityId)
    : normalized[0];
  const snapshot = imported ? null : await readSnapshot(athleteId);
  const legacy = activityId
    ? snapshot?.athlete.activities.find((item) => item.id === activityId)
    : snapshot?.athlete.activities[0];
  const activity = imported
    ? {
        id: imported.id,
        name: imported.name,
        distance: imported.distanceM,
        duration: imported.elapsedS,
      }
    : legacy;
  if (activityId && !activity) return null;
  const body = activity
    ? `Oi! Vi seu treino de ${cleanActivity(activity)}. Parabéns pela dedicação! Como você se sentiu durante a atividade?`
    : "Oi! Passando para saber como estão indo os treinos. Como você está se sentindo?";
  const id = randomUUID();
  const timestamp = now();
  await database().execute({
    sql: "INSERT INTO message_queue (id,athlete_id,activity_id,message_type,body,status,approved_by,approved_at,attempt_count,created_at,updated_at) VALUES (?,?,?,'training_checkin',?,'draft',NULL,NULL,0,?,?)",
    args: [id, athleteId, activity?.id ?? null, body, timestamp, timestamp],
  });
  return {
    id,
    athleteId,
    activityId: activity?.id ?? null,
    messageType: "training_checkin",
    body,
    status: "draft",
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

export async function listMessages(athleteId: string) {
  await ensureAthletes();
  const result = await database().execute({
    sql: "SELECT id,athlete_id,activity_id,message_type,body,status,approved_by,approved_at,attempt_count,created_at,updated_at FROM message_queue WHERE athlete_id=? ORDER BY created_at DESC",
    args: [athleteId],
  });
  return result.rows.map((row) => ({
    id: String(row.id),
    athleteId: String(row.athlete_id),
    activityId: row.activity_id == null ? null : String(row.activity_id),
    messageType: String(row.message_type),
    body: String(row.body),
    status: String(row.status),
    approvedBy: row.approved_by == null ? null : String(row.approved_by),
    approvedAt: row.approved_at == null ? null : String(row.approved_at),
    attemptCount: Number(row.attempt_count),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  }));
}

async function audit(athleteId: string, messageId: string, action: string) {
  await database().execute({
    sql: "INSERT INTO audit_events (id,athlete_id,actor,action,entity_type,entity_id,details_json,created_at) VALUES (?,?,? ,?,'message',?,?,?)",
    args: [
      randomUUID(),
      athleteId,
      "coach",
      `message_${action}`,
      messageId,
      JSON.stringify({}),
      now(),
    ],
  });
}

export async function approveMessages(
  athleteId: string,
  messageIds: string[],
  approvedBy: string,
) {
  await ensureAthletes();
  const timestamp = now();
  const rows = await database().execute({
    sql: `SELECT id FROM message_queue WHERE athlete_id=? AND status='draft' AND id IN (${messageIds.map(() => "?").join(",")})`,
    args: [athleteId, ...messageIds],
  });
  const ids = rows.rows.map((row) => String(row.id));
  if (ids.length !== messageIds.length) return null;
  await database().batch(
    ids.map((id) => ({
      sql: "UPDATE message_queue SET status='approved',approved_by=?,approved_at=?,updated_at=? WHERE id=? AND athlete_id=? AND status='draft'",
      args: [approvedBy, timestamp, timestamp, id, athleteId],
    })),
    "write",
  );
  for (const id of ids) await audit(athleteId, id, "approved");
  return ids;
}

export async function editMessage(
  athleteId: string,
  messageId: string,
  body: string,
) {
  await ensureAthletes();
  const result = await database().execute({
    sql: "UPDATE message_queue SET body=?,updated_at=? WHERE id=? AND athlete_id=? AND status='draft'",
    args: [body, now(), messageId, athleteId],
  });
  return result.rowsAffected > 0;
}

export async function openMessage(athleteId: string, messageId: string) {
  await ensureAthletes();
  const result = await database().execute({
    sql: "SELECT m.body,a.telefone_whatsapp FROM message_queue m JOIN athletes a ON a.id=m.athlete_id WHERE m.id=? AND m.athlete_id=? AND m.status='approved'",
    args: [messageId, athleteId],
  });
  const row = result.rows[0];
  if (!row) return null;
  const phone = String(row.telefone_whatsapp).replace(/\D/g, "");
  if (phone.length < 10 || phone.length > 15) return null;
  const changed = await database().execute({
    sql: "UPDATE message_queue SET status='opened',attempt_count=attempt_count+1,updated_at=? WHERE id=? AND athlete_id=? AND status='approved'",
    args: [now(), messageId, athleteId],
  });
  if (!changed.rowsAffected) return null;
  await audit(athleteId, messageId, "opened");
  return `https://wa.me/${phone}?text=${encodeURIComponent(String(row.body))}`;
}
