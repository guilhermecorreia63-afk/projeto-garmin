import { requireAthlete } from "@/lib/management-service";
import { localOnly } from "@/lib/security";
import { apiError, json } from "@/lib/api-utils";
import {
  getNormalizedActivity,
  listTrainingSessions,
} from "@/lib/activity-store";
import { analyzeBlocks, analyzePostWorkout } from "@/lib/session-analysis";
import { attendance } from "@/lib/attendance";
import { readWorkoutAnalysis } from "@/lib/workout-analysis-service";
export const runtime = "nodejs";
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string; activityId: string }> },
) {
  const denied = localOnly(request);
  if (denied) return denied;
  try {
    const { id, activityId } = await context.params;
    const record = await requireAthlete(id);
    const activity = await getNormalizedActivity(id, activityId);
    if (!activity) return json({ error: "Atividade não encontrada." }, 404);
    const sessions = await listTrainingSessions(
      id,
      activity.startedAt.slice(0, 10),
      activity.startedAt.slice(0, 10),
    );
    const session = sessions[0] ?? null;
    const attendanceEntry =
      attendance(record.athlete, record.profile.schedule, new Date(), 14).find(
        (day) => day.date === activity.startedAt.slice(0, 10),
      ) ?? null;
    const comparison = session
      ? analyzeBlocks(
          session.blocks,
          activity.laps.map((l) => ({
            id: l.id,
            index: l.index,
            distanceM: l.distanceM,
            elapsedS: l.elapsedS,
            movingS: l.movingS,
            pausedS: l.pausedS,
            elevationGainM: l.elevationGainM,
            averageHR: l.averageHR,
            maxHR: l.maxHR,
            averageCadence: l.cadence,
            averagePower: l.averagePower,
            startedAt: l.startedAt,
          })),
        )
      : null;
    return json({
      activity,
      automaticAnalysis: await readWorkoutAnalysis(id, activityId),
      postWorkout: analyzePostWorkout({
        id: activity.id,
        kind: activity.sport,
        distanceM: activity.distanceM,
        elapsedS: activity.elapsedS,
        movingS: activity.movingS,
        pauseCount: activity.pauseCount,
        pausedS: activity.pausedS,
        averageHR: activity.averageHR,
        maxHR: activity.maxHR,
        elevationGainM: activity.elevationGainM,
        laps: activity.laps.map((l) => ({
          id: l.id,
          index: l.index,
          distanceM: l.distanceM,
          elapsedS: l.elapsedS,
          movingS: l.movingS,
          pausedS: l.pausedS,
          elevationGainM: l.elevationGainM,
          averageHR: l.averageHR,
          maxHR: l.maxHR,
          averageCadence: l.cadence,
          averagePower: l.averagePower,
          startedAt: l.startedAt,
        })),
      }),
      attendance: attendanceEntry,
      session,
      comparison,
    });
  } catch (error) {
    return apiError(error);
  }
}
