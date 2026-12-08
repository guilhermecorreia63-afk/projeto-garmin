import type { Schedule } from "./management-types";
import { dayKey, shiftDay } from "./dates";

export type GoalType = "distance" | "frequency" | "race";
export type GoalStatus = "active" | "archived";
export type AthleteGoal = {
  id: string;
  athleteId: string;
  title: string;
  goalType: GoalType;
  startDate: string;
  endDate: string;
  targetDistanceM: number | null;
  targetSessionsPerWeek: number;
  raceName: string | null;
  raceDate: string | null;
  raceDistanceM: number | null;
  targetPaceSPerKm: number | null;
  status: GoalStatus;
  createdAt: string;
  updatedAt: string;
};
export type GoalActivity = {
  id: string;
  sport: string;
  startedAt: string;
  distanceM: number;
  movingS: number | null;
};
export type GoalPoint = { date: string; actual: number; expected: number };
export type GoalProgress = {
  goal: AthleteGoal;
  actualDistanceM: number;
  actualSessions: number;
  progressPercent: number;
  targetSessions: number;
  remainingSessions: number;
  expectedDistanceM: number | null;
  distanceRemainingM: number | null;
  requiredMPerRemainingSession: number | null;
  expectedSessions: number;
  daysRemaining: number;
  daysElapsed: number;
  status: "upcoming" | "ahead" | "on-track" | "behind" | "complete" | "expired";
  deltaDistanceM: number | null;
  deltaSessions: number;
  raceDays: number | null;
  recentAveragePaceSPerKm: number | null;
  points: GoalPoint[];
  guidance: string;
  seasonalNote: string | null;
};
export type SharedGoalProgress = Omit<GoalProgress, "goal"> & {
  goal: Pick<
    AthleteGoal,
    | "id"
    | "title"
    | "goalType"
    | "startDate"
    | "endDate"
    | "targetDistanceM"
    | "targetSessionsPerWeek"
    | "raceName"
    | "raceDate"
    | "raceDistanceM"
    | "targetPaceSPerKm"
    | "status"
  >;
};
const validDate = (value: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T12:00:00Z`);
  return (
    Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
  );
};
const daysBetween = (a: string, b: string) =>
  Math.round(
    (Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000,
  );
const isRun = (sport: string) =>
  /running|run|corrida|trail_run|treadmill_run/i.test(sport);
const paceOf = (activities: GoalActivity[]) => {
  const runs = activities.filter(
    (a) =>
      isRun(a.sport) && a.distanceM > 0 && a.movingS !== null && a.movingS > 0,
  );
  const distance = runs.reduce((n, a) => n + a.distanceM, 0);
  const moving = runs.reduce((n, a) => n + a.movingS!, 0);
  return distance > 0 ? (moving * 1000) / distance : null;
};
function round(value: number) {
  return Math.round(value);
}
export function calculateGoalProgress(
  goal: AthleteGoal,
  source: GoalActivity[],
  schedule: Schedule,
  now = new Date(),
  timezone = "America/Sao_Paulo",
): GoalProgress {
  if (
    !validDate(goal.startDate) ||
    !validDate(goal.endDate) ||
    goal.endDate < goal.startDate
  )
    throw new RangeError("Período da meta inválido.");
  const today = dayKey(now, timezone),
    totalDays = daysBetween(goal.startDate, goal.endDate) + 1;
  const daysElapsed =
    today < goal.startDate
      ? 0
      : Math.min(totalDays, daysBetween(goal.startDate, today) + 1);
  const daysRemaining =
    today > goal.endDate
      ? 0
      : Math.max(
          0,
          daysBetween(
            today < goal.startDate ? goal.startDate : today,
            goal.endDate,
          ),
        );
  const uniqueActivities = [
    ...new Map(source.map((activity) => [activity.id, activity])).values(),
  ];
  const activities = uniqueActivities
    .map((activity) => ({
      activity,
      date: Number.isFinite(Date.parse(activity.startedAt))
        ? dayKey(new Date(activity.startedAt), timezone)
        : "",
    }))
    .filter(
      ({ activity, date }) =>
        isRun(activity.sport) &&
        activity.distanceM > 0 &&
        Number.isFinite(activity.distanceM) &&
        validDate(date) &&
        date >= goal.startDate &&
        date <= goal.endDate &&
        date <= today,
    )
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        a.activity.id.localeCompare(b.activity.id),
    );
  const datedActivities = activities;
  const actualDistanceM = activities.reduce(
      (n, a) => n + a.activity.distanceM,
      0,
    ),
    actualSessions = activities.length;
  const targetSessions = Math.ceil(
    (goal.targetSessionsPerWeek * totalDays) / 7,
  );
  const progressTarget =
    goal.goalType === "distance" ? (goal.targetDistanceM ?? 0) : targetSessions;
  const progressActual =
    goal.goalType === "distance" ? actualDistanceM : actualSessions;
  const progressPercent =
    progressTarget > 0 ? (progressActual / progressTarget) * 100 : 0;
  const elapsedFraction = daysElapsed / totalDays;
  const expectedSessions = targetSessions * elapsedFraction;
  const remainingSessions = Math.max(0, targetSessions - actualSessions);
  const expectedDistanceM =
    goal.goalType === "distance" && goal.targetDistanceM !== null
      ? goal.targetDistanceM * elapsedFraction
      : null;
  const distanceRemainingM =
    goal.goalType === "distance" && goal.targetDistanceM !== null
      ? Math.max(0, goal.targetDistanceM - actualDistanceM)
      : null;
  const requiredMPerRemainingSession =
    distanceRemainingM !== null && remainingSessions > 0
      ? distanceRemainingM / remainingSessions
      : null;
  const deltaDistanceM =
    expectedDistanceM === null ? null : actualDistanceM - expectedDistanceM;
  const deltaSessions = actualSessions - expectedSessions;
  let status: GoalProgress["status"];
  if (today < goal.startDate) status = "upcoming";
  else if (
    goal.goalType === "race" &&
    goal.raceDate !== null &&
    validDate(goal.raceDate) &&
    today > goal.raceDate
  )
    status = "expired";
  else if (
    goal.goalType === "distance" &&
    goal.targetDistanceM !== null &&
    actualDistanceM >= goal.targetDistanceM
  )
    status = "complete";
  else if (goal.goalType === "frequency" && actualSessions >= targetSessions)
    status = "complete";
  else if (today > goal.endDate) status = "expired";
  else {
    const delta =
      goal.goalType === "distance" ? (deltaDistanceM ?? 0) : deltaSessions;
    const tolerance =
      goal.goalType === "distance"
        ? Math.max(1000, (goal.targetDistanceM ?? 0) * 0.03)
        : 1;
    status =
      delta > tolerance ? "ahead" : delta < -tolerance ? "behind" : "on-track";
  }
  const raceDate = goal.goalType === "race" ? goal.raceDate : null;
  const raceDays =
    raceDate && validDate(raceDate) ? daysBetween(today, raceDate) : null;
  const weekly: number[] = [];
  for (let offset = 0; offset < totalDays; offset += 7) weekly.push(offset);
  if (weekly[weekly.length - 1] !== totalDays - 1) weekly.push(totalDays - 1);
  const points: GoalPoint[] = weekly.map((offset) => {
    const date = shiftDay(goal.startDate, offset);
    const end = shiftDay(date, Math.min(6, totalDays - offset));
    const completed = datedActivities.filter((a) => a.date <= end);
    const expectedDays = Math.min(
      totalDays,
      Math.max(0, daysBetween(goal.startDate, end) + 1),
    );
    return {
      date,
      actual:
        goal.goalType === "distance"
          ? completed.reduce((n, a) => n + a.activity.distanceM, 0) / 1000
          : completed.length,
      expected:
        goal.goalType === "distance"
          ? (((goal.targetDistanceM ?? 0) / 1000) * expectedDays) / totalDays
          : (targetSessions * expectedDays) / totalDays,
    };
  });
  const hasPlannedRun = Object.values(schedule.week).some(
    (plan) => plan.modality === "Corrida" || plan.modality === "Longão",
  );
  const guidance =
    status === "complete"
      ? "Meta concluída. Preserve descanso e ajuste o próximo desafio com o treinador."
      : status === "upcoming"
        ? "A meta ainda não começou. Combine uma rotina sustentável antes do início."
        : status === "behind" &&
            distanceRemainingM !== null &&
            remainingSessions > 0
          ? `Saldo de ${(distanceRemainingM / 1000).toFixed(1)} km. A média aritmética nas ${remainingSessions} sessões previstas seria cerca de ${((requiredMPerRemainingSession ?? 0) / 1000).toFixed(1)} km por sessão; mantenha apenas se couber na rotina e recuperação. Caso contrário, redistribua em mais semanas ou ajuste o prazo com o treinador; não compense de uma vez.`
          : status === "behind" && distanceRemainingM !== null
            ? `Saldo de ${(distanceRemainingM / 1000).toFixed(1)} km sem sessões previstas restantes no período. Ajuste a meta ou o prazo com o treinador; não acrescente treinos para compensar de uma vez.`
            : status === "behind"
              ? `Faltam ${remainingSessions} sessão(ões) da frequência planejada. Redistribua gradualmente com o treinador; não acumule treinos no descanso.`
              : status === "ahead"
                ? "Você está adiantado em relação à trajetória. Mantenha folgas; não é necessário aumentar a carga para avançar mais."
                : status === "expired"
                  ? "Período encerrado. Revise o resultado e defina uma nova meta realista, sem recuperar o saldo de forma abrupta."
                  : goal.goalType === "race" && !hasPlannedRun
                    ? "Prova no horizonte. Considere combinar com o treinador uma frequência semanal que também respeite sua recuperação."
                    : "Você está no ritmo planejado. Mantenha a rotina flexível e ajuste em semanas mais corridas.";
  const recent = datedActivities
    .filter((a) => a.date >= shiftDay(today, -29) && a.date <= today)
    .map((a) => a.activity);
  const recentAveragePaceSPerKm = paceOf(recent);
  const month = Number(today.slice(5, 7));
  const seasonalNote =
    month === 11 || month === 12 || month === 1
      ? "No fim e início do ano, priorize uma rotina flexível, descansos e bem-estar. Se a agenda mudar, ajuste a meta em vez de tentar recuperar tudo de uma vez."
      : null;
  return {
    goal,
    actualDistanceM,
    actualSessions,
    progressPercent,
    targetSessions,
    remainingSessions,
    expectedDistanceM,
    distanceRemainingM,
    requiredMPerRemainingSession,
    expectedSessions,
    daysRemaining,
    daysElapsed,
    status,
    deltaDistanceM,
    deltaSessions,
    raceDays,
    recentAveragePaceSPerKm,
    points,
    guidance,
    seasonalNote,
  };
}
