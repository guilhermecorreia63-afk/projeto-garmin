import "server-only";
import { ensureAthletes, listAthletes, getAthlete } from "./athletes";
import type { DashboardData } from "./types";
import { listNormalizedActivities } from "./activity-store";
export async function getDashboard(): Promise<DashboardData> {
  await ensureAthletes();
  const profiles = await listAthletes();
  const records = await Promise.all(profiles.map((p) => getAthlete(p.id)));
  const managed = records.filter((r): r is NonNullable<typeof r> => r !== null);
  const athletes = await Promise.all(
    managed.map(async (record) => {
      const normalized = await listNormalizedActivities(record.profile.id, 120);
      if (!normalized.length) return record.athlete;
      const activities = normalized.map((item) => {
        const garminSource = item.sources.find(
          (source) => source.provider === "garmin",
        );
        const legacy = garminSource
          ? record.athlete.activities.find((a) => a.id === garminSource.id)
          : undefined;
        return {
          id: item.id,
          name: item.name,
          type: item.sport,
          start: item.startedAt,
          distance: item.distanceM,
          duration: item.elapsedS,
          averageHR: item.averageHR,
          maxHR: item.maxHR,
          averageSpeed:
            item.movingS && item.movingS > 0
              ? item.distanceM / item.movingS
              : (legacy?.averageSpeed ?? null),
          aerobicEffect: item.aerobicEffect,
          anaerobicEffect: item.anaerobicEffect,
          load: item.trainingLoad,
          zones: legacy?.zones ?? [null, null, null, null, null],
          cadence: item.cadence,
          verticalOscillation: legacy?.verticalOscillation ?? null,
          groundContactTime: legacy?.groundContactTime ?? null,
          sets: legacy?.sets ?? null,
          reps: legacy?.reps ?? null,
          blocks: item.laps.length
            ? item.laps.map((lap, index) => ({
                label: `Parcial ${index + 1}`,
                distance: lap.distanceM,
                duration: lap.movingS ?? lap.elapsedS,
                reps: null,
              }))
            : (legacy?.blocks ?? []),
          movingTime: item.movingS,
          elapsedTime: item.elapsedS,
          pauseCount: item.pauseCount,
          pausedTime: item.pausedS,
          elevationGain: item.elevationGainM,
          averageCadence: item.cadence,
          averagePower: item.averagePower,
          strideLength: item.strideLength,
          sourceProvider: (item.sources.length > 1
            ? "merged"
            : (item.sources[0]?.provider ?? "garmin")) as
            "garmin" | "strava" | "merged",
        };
      });
      return { ...record.athlete, activities };
    }),
  );
  const principal = managed.find((r) => r.profile.principal) ?? managed[0];
  return {
    athletes,
    profiles,
    configured: principal?.profile.connected ?? false,
    lastSync: principal?.lastSync ?? null,
    syncErrors: principal?.syncErrors ?? [],
    coverageStart: principal?.athlete.coverageStart ?? null,
    coverageEnd: principal?.athlete.coverageEnd ?? null,
  };
}
