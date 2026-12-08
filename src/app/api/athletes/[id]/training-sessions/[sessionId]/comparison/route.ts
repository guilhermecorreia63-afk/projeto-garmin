import { analyzeBlocks } from "@/lib/session-analysis";
import { database } from "@/lib/db";
import { localOnly } from "@/lib/security";
import { apiError, json, readBody } from "@/lib/api-utils";
import { requireAthlete } from "@/lib/management-service";
import { trainingMatchSchema } from "@/lib/training-validation";
import { matchActivityToSession } from "@/lib/activity-store";
export const runtime = "nodejs";
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string; sessionId: string }> },
) {
  const denied = localOnly(request);
  if (denied) return denied;
  try {
    const { id, sessionId } = await context.params;
    await requireAthlete(id);
    const session = await database().execute({
      sql: "SELECT id FROM training_sessions WHERE id=? AND athlete_id=?",
      args: [sessionId, id],
    });
    if (!session.rows.length)
      return json({ error: "Sessao nao encontrada." }, 404);
    const rows = await database().execute({
      sql: "SELECT b.id,b.position,b.block_type,b.label,b.target_distance_m,b.target_duration_s,b.pace_min_s_per_km,b.pace_max_s_per_km,m.activity_id FROM training_blocks b LEFT JOIN activity_block_matches m ON m.training_block_id=b.id WHERE b.training_session_id=? ORDER BY b.position",
      args: [sessionId],
    });
    const activityId = rows.rows.find((r) => r.activity_id)?.activity_id;
    if (!activityId)
      return json({
        analysis: null,
        availableActivities: (
          await database().execute({
            sql: "SELECT id,name,started_at FROM activities WHERE athlete_id=? AND sport IN ('run','running','Run','trail_running') ORDER BY started_at DESC LIMIT 40",
            args: [id],
          })
        ).rows,
      });
    const laps = await database().execute({
      sql: "SELECT l.* FROM activity_laps l WHERE l.activity_id=? ORDER BY l.lap_index",
      args: [activityId],
    });
    const blocks = rows.rows.map((r) => ({
      id: String(r.id),
      position: Number(r.position),
      type: String(r.block_type) as
        | "warmup"
        | "work"
        | "recovery"
        | "cooldown"
        | "steady"
        | "rest"
        | "other",
      label: String(r.label),
      targetDistanceM:
        r.target_distance_m == null ? null : Number(r.target_distance_m),
      targetDurationS:
        r.target_duration_s == null ? null : Number(r.target_duration_s),
      targetPaceMinSPerKm:
        r.pace_min_s_per_km == null ? null : Number(r.pace_min_s_per_km),
      targetPaceMaxSPerKm:
        r.pace_max_s_per_km == null ? null : Number(r.pace_max_s_per_km),
    }));
    const normalized = laps.rows.map((r) => ({
      id: String(r.id),
      index: Number(r.lap_index),
      distanceM: r.distance_m == null ? null : Number(r.distance_m),
      elapsedS: r.elapsed_s == null ? null : Number(r.elapsed_s),
      movingS: r.moving_s == null ? null : Number(r.moving_s),
      pausedS: r.paused_s == null ? null : Number(r.paused_s),
      averageHR: r.average_hr == null ? null : Number(r.average_hr),
      maxHR: r.max_hr == null ? null : Number(r.max_hr),
      averageCadence: r.cadence == null ? null : Number(r.cadence),
      averagePower: r.average_power == null ? null : Number(r.average_power),
      elevationGainM:
        r.elevation_gain_m == null ? null : Number(r.elevation_gain_m),
      startedAt: r.started_at == null ? null : String(r.started_at),
    }));
    return json({ activityId, analysis: analyzeBlocks(blocks, normalized) });
  } catch (error) {
    return apiError(error);
  }
}
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string; sessionId: string }> },
) {
  const denied = localOnly(request);
  if (denied) return denied;
  try {
    const { id, sessionId } = await context.params;
    await requireAthlete(id, true);
    const body = await readBody(request, trainingMatchSchema);
    if (body.sessionId !== sessionId)
      return json({ error: "Sessao divergente." }, 400);
    await matchActivityToSession(id, sessionId, body.activityId);
    return json({ ok: true });
  } catch (error) {
    return apiError(error);
  }
}
