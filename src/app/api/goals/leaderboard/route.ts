import { localOnly } from "@/lib/security";
import { apiError, json } from "@/lib/api-utils";
import { listAthletes, getAthlete } from "@/lib/athletes";
import { listGoals } from "@/lib/goal-store";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const titleKey = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLocaleLowerCase("pt-BR")
    .replace(/\s+/g, " ");
export async function GET(request: Request) {
  const denied = localOnly(request);
  if (denied) return denied;
  try {
    const profiles = (await listAthletes()).filter((profile) => !profile.demo);
    const groups = new Map<
      string,
      {
        id: string;
        title: string;
        goalType: string;
        startDate: string;
        endDate: string;
        targetDistanceM: number | null;
        targetSessionsPerWeek: number;
        raceName: string | null;
        raceDate: string | null;
        entries: {
          athleteId: string;
          athleteName: string;
          actualDistanceM: number;
          actualSessions: number;
          targetValue: number;
          progressPercent: number;
          status: string;
          daysRemaining: number;
        }[];
      }
    >();
    for (const profile of profiles) {
      const record = await getAthlete(profile.id);
      if (!record) continue;
      for (const progress of await listGoals(
        profile.id,
        record.profile.schedule,
        new Date(),
        false,
      )) {
        const goal = progress.goal;
        const targetValue =
          goal.goalType === "distance"
            ? (goal.targetDistanceM ?? 0)
            : progress.targetSessions;
        const actualValue =
          goal.goalType === "distance"
            ? progress.actualDistanceM
            : progress.actualSessions;
        const key = [
          goal.goalType,
          titleKey(goal.title),
          goal.startDate,
          goal.endDate,
          goal.targetDistanceM ?? "",
          goal.targetSessionsPerWeek,
          goal.raceDate ?? "",
          goal.raceDistanceM ?? "",
        ].join("|");
        let group = groups.get(key);
        if (!group) {
          group = {
            id: key,
            title: goal.title,
            goalType: goal.goalType,
            startDate: goal.startDate,
            endDate: goal.endDate,
            targetDistanceM: goal.targetDistanceM,
            targetSessionsPerWeek: goal.targetSessionsPerWeek,
            raceName: goal.raceName,
            raceDate: goal.raceDate,
            entries: [],
          };
          groups.set(key, group);
        }
        group.entries.push({
          athleteId: profile.id,
          athleteName: profile.name,
          actualDistanceM: progress.actualDistanceM,
          actualSessions: progress.actualSessions,
          targetValue,
          progressPercent:
            targetValue > 0 ? (actualValue / targetValue) * 100 : 0,
          status: progress.status,
          daysRemaining: progress.daysRemaining,
        });
      }
    }
    const leaderboard = [...groups.values()]
      .map((group) => ({
        ...group,
        entries: group.entries.sort(
          (a, b) =>
            b.progressPercent - a.progressPercent ||
            b.actualDistanceM - a.actualDistanceM ||
            a.athleteName.localeCompare(b.athleteName),
        ),
      }))
      .sort((a, b) => a.title.localeCompare(b.title));
    return json({ leaderboard });
  } catch (error) {
    return apiError(error);
  }
}
