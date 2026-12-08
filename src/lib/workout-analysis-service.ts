import "server-only";
import { getNormalizedActivity } from "./activity-store";
import { analyzeWorkout } from "./automatic-workout-analysis";
import type {
  WorkoutAnalysisInput,
  WorkoutAnalysisResponse,
} from "./workout-analysis-types";

export async function readWorkoutAnalysis(
  athleteId: string,
  activityId: string,
  includeHeartRate = true,
): Promise<WorkoutAnalysisResponse | null> {
  const activity = await getNormalizedActivity(athleteId, activityId);
  if (!activity) return null;
  const input: WorkoutAnalysisInput = {
    id: activity.id,
    name: activity.name,
    sport: activity.sport,
    startedAt: activity.startedAt,
    distanceM: activity.distanceM,
    elapsedS: activity.elapsedS,
    movingS: activity.movingS,
    pauseCount: activity.pauseCount,
    pausedS: activity.pausedS,
    elevationGainM: activity.elevationGainM,
    averageHR: includeHeartRate ? activity.averageHR : null,
    maxHR: includeHeartRate ? activity.maxHR : null,
    cadence: activity.cadence,
    averagePower: activity.averagePower,
    strideLength: activity.strideLength,
    provider: activity.lapProvider ?? activity.sources[0]?.provider ?? null,
    laps: activity.laps.map((lap) => ({
      ...lap,
      averageHR: includeHeartRate ? lap.averageHR : null,
      maxHR: includeHeartRate ? lap.maxHR : null,
    })),
    evidence: {
      ...activity.workoutEvidence,
      samples: activity.workoutEvidence.samples.map((sample) => ({
        ...sample,
        heartRate: includeHeartRate ? sample.heartRate : null,
      })),
    },
  };
  return { activity: input, analysis: analyzeWorkout(input) };
}
