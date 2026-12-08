import type { Activity, Athlete } from "./types";
import type {
  AttendanceEntry,
  AthleteProfile,
  Schedule,
  TrainingPlan,
} from "./management-types";
import { dayKey, shiftDay } from "./dates";

const rest = (): TrainingPlan => ({
  modality: "Descanso",
  distanceKm: null,
  durationMinutes: null,
});
const validDate = (key: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(key) &&
  !Number.isNaN(Date.parse(`${key}T12:00:00Z`)) &&
  new Date(`${key}T12:00:00Z`).toISOString().slice(0, 10) === key;
const weekday = (key: string) =>
  String(new Date(`${key}T12:00:00Z`).getUTCDay() || 7);

export function defaultSchedule(effectiveFrom = dayKey(new Date())): Schedule {
  return {
    effectiveFrom,
    week: {
      "1": { modality: "Corrida", distanceKm: null, durationMinutes: null },
      "2": rest(),
      "3": { modality: "Corrida", distanceKm: null, durationMinutes: null },
      "4": rest(),
      "5": { modality: "Corrida", distanceKm: null, durationMinutes: null },
      "6": { modality: "Longão", distanceKm: null, durationMinutes: null },
      "7": rest(),
    },
    exceptions: {},
  };
}

export function getPlan(schedule: Schedule, date: string): TrainingPlan {
  if (!validDate(date))
    return { modality: "Descanso", distanceKm: null, durationMinutes: null };
  if (date < schedule.effectiveFrom) return rest();
  return schedule.exceptions[date] ?? schedule.week[weekday(date)] ?? rest();
}

function matches(plan: TrainingPlan, a: Activity): boolean {
  const type = a.type.toLowerCase();
  if (plan.modality === "Corrida" || plan.modality === "Longão")
    return /running|trail|treadmill|corrida/.test(type);
  if (plan.modality === "Força") return /strength/.test(type);
  if (plan.modality === "Natação") return /swim/.test(type);
  if (plan.modality === "Ciclismo") return /cycling|bike/.test(type);
  return false;
}

export function attendance(
  athlete: Athlete,
  schedule: Schedule,
  now = new Date(),
  days = 14,
): AttendanceEntry[] {
  const today = dayKey(now);
  const count = Math.max(0, Math.floor(days));
  return Array.from({ length: count }, (_, i) =>
    shiftDay(today, i - count + 1),
  ).map((date) => {
    const plan = getPlan(schedule, date);
    if (date < schedule.effectiveFrom)
      return { date, plan, status: "sem_dados", activityIds: [] };
    const activities = athlete.activities.filter((a) => {
      const start = new Date(a.start);
      return (
        !Number.isNaN(start.getTime()) &&
        dayKey(start) === date &&
        matches(plan, a)
      );
    });
    if (activities.length)
      return {
        date,
        plan,
        status: "realizado",
        activityIds: activities.map((a) => a.id),
      };
    if (plan.modality === "Descanso")
      return {
        date,
        plan,
        status: plan.movedFrom || plan.movedTo ? "remanejado" : "descanso",
        activityIds: [],
      };
    const coverageValid =
      !!athlete.coverageStart &&
      !!athlete.coverageEnd &&
      validDate(athlete.coverageStart) &&
      validDate(athlete.coverageEnd) &&
      date >= athlete.coverageStart &&
      date <= athlete.coverageEnd;
    return {
      date,
      plan,
      status:
        date >= today ? "pendente" : coverageValid ? "falta" : "sem_dados",
      activityIds: [],
    };
  });
}

export function reschedule(
  schedule: Schedule,
  from: string,
  to: string,
  mode: "move" | "swap" = "swap",
): Schedule {
  if (
    !validDate(from) ||
    !validDate(to) ||
    from === to ||
    weekday(from) === weekday(to) ||
    shiftDay(from, -(Number(weekday(from)) - 1)) !==
      shiftDay(to, -(Number(weekday(to)) - 1))
  )
    throw new Error(
      "Datas devem pertencer à mesma semana ISO e ser distintas.",
    );
  const weekStart = shiftDay(from, -(Number(weekday(from)) - 1));
  const dates = Array.from({ length: 7 }, (_, i) => shiftDay(weekStart, i));
  const prior = schedule.exceptions;
  const exceptions = { ...prior };
  const cleanPlan = (plan: TrainingPlan): TrainingPlan => {
    const { movedFrom, movedTo, ...clean } = plan;
    return clean;
  };
  const source = cleanPlan(
    prior[from] ?? schedule.week[weekday(from)] ?? rest(),
  );
  const destination = cleanPlan(
    prior[to] ?? schedule.week[weekday(to)] ?? rest(),
  );
  if (mode === "move" && destination.modality !== "Descanso")
    throw new Error("O destino precisa estar em descanso para mover o treino.");
  if (mode === "move" && source.modality === "Descanso")
    throw new Error("Selecione um treino para mover, nao um descanso.");
  const clear = (p: TrainingPlan): TrainingPlan => ({
    modality: p.modality,
    distanceKm: p.modality === "Descanso" ? null : p.distanceKm,
    durationMinutes: p.modality === "Descanso" ? null : p.durationMinutes,
  });
  const undo =
    mode === "swap" &&
    ((prior[from]?.movedTo === to && prior[to]?.movedFrom === from) ||
      (prior[from]?.movedFrom === to && prior[to]?.movedTo === from));
  // Keep earlier origins attached to the workout when it is moved a second time.
  for (const key of dates) {
    if (key === from || key === to || !prior[key]) continue;
    const plan = prior[key];
    if (plan.movedTo === from && source.modality !== "Descanso")
      exceptions[key] = { ...plan, movedTo: to };
    else if (plan.movedTo === to && destination.modality !== "Descanso")
      exceptions[key] = { ...plan, movedTo: from };
  }
  exceptions[from] = clear(destination);
  exceptions[to] = clear(source);
  if (!undo) {
    if (source.modality !== "Descanso") {
      exceptions[from].movedTo = to;
      exceptions[to].movedFrom = from;
    }
    if (destination.modality !== "Descanso") {
      exceptions[to].movedTo = from;
      exceptions[from].movedFrom = to;
    }
  }
  return { ...schedule, exceptions };
}

export function whatsappLink(
  profile: AthleteProfile,
  message?: string,
): string | null {
  const raw = profile.whatsapp.trim();
  const digits = raw.replace(/\D/g, "");
  if (
    !/^\+?[\d\s().-]+$/.test(raw) ||
    digits.length < 10 ||
    digits.length > 15 ||
    !/\d/.test(raw)
  )
    return null;
  const text =
    message ??
    `Olá, ${profile.name}! Como você está se sentindo com os treinos? Estou à disposição para conversarmos.`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}
