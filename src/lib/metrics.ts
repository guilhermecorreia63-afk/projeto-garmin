import type { Athlete } from "./types";
import { dayKey, shiftDay } from "./dates";

export function formatPace(speed: number | null): string {
  if (!speed || !Number.isFinite(speed) || speed <= 0) return "--";
  const total = Math.round(1000 / speed);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}
export function formatDuration(seconds: number): string {
  const minutes = Math.floor(Math.max(0, seconds) / 60);
  return minutes >= 60
    ? `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}min`
    : `${minutes}min`;
}
export function analyze(athlete: Athlete, now = new Date()) {
  const today = dayKey(now);
  const recent = athlete.activities.filter((a) => {
    const d = dayKey(new Date(a.start));
    return d >= shiftDay(today, -27) && d <= today;
  });
  const running = (type: string) =>
    [
      "running",
      "trail_running",
      "treadmill_running",
      "track_running",
      "street_running",
    ].includes(type);
  const daysAgo = (start: string) =>
    Math.round(
      (Date.parse(`${today}T12:00:00Z`) -
        Date.parse(`${dayKey(new Date(start))}T12:00:00Z`)) /
        86400000,
    );
  const week = recent.filter((a) => daysAgo(a.start) < 7);
  const previous = recent.filter(
    (a) => daysAgo(a.start) >= 7 && daysAgo(a.start) < 14,
  );
  const km = (list: typeof recent) =>
    list
      .filter((a) => running(a.type))
      .reduce((s, a) => s + a.distance / 1000, 0);
  const weeklyKm = km(week),
    previousKm = km(previous);
  const covered =
    !!athlete.coverageStart &&
    athlete.coverageStart <= shiftDay(today, -27) &&
    !!athlete.coverageEnd &&
    athlete.coverageEnd >= today;
  const vendorLoad = recent.length > 0 && recent.every((a) => a.load !== null);
  const load = (list: typeof recent) =>
    list.reduce((s, a) => s + (vendorLoad ? a.load! : a.duration / 60), 0);
  const chronic = load(recent) / 4;
  const acwr = covered && chronic > 0 ? load(week) / chronic : null;
  const volumeChange =
    covered && previousKm > 0
      ? ((weeklyKm - previousKm) / previousKm) * 100
      : null;
  const weekly = Array.from({ length: 8 }, (_, i) => {
    const end = shiftDay(today, -(7 - i) * 7);
    const start = shiftDay(end, -6);
    const items = athlete.activities.filter((a) => {
      const key = dayKey(new Date(a.start));
      return key >= start && key <= end;
    });
    return {
      week: `${start.slice(8, 10)}/${start.slice(5, 7)}`,
      km: Number(km(items).toFixed(1)),
      minutes: Math.round(items.reduce((s, a) => s + a.duration / 60, 0)),
    };
  });
  const activeWeeks = [0, 1, 2, 3].filter((w) =>
    recent.some((a) => Math.floor(daysAgo(a.start) / 7) === w),
  ).length;
  const consistency = covered ? (activeWeeks / 4) * 100 : 0;
  const health = athlete.health.filter((h) => h.date === today)[0];
  const alerts: {
    title: string;
    detail: string;
    severity: "warning" | "danger" | "info";
  }[] = [];
  if (health?.rhr && health.rhr7 && health.rhr - health.rhr7 > 5)
    alerts.push({
      title: "Sinal de fadiga",
      detail: `FC de repouso ${health.rhr - health.rhr7} bpm acima da media de 7 dias. Avaliar contexto e recuperacao.`,
      severity: "warning",
    });
  if (health?.sleepSeconds && health.sleepSeconds < 6 * 3600)
    alerts.push({
      title: "Sono reduzido",
      detail: "Menos de 6 horas de sono. Limiar de triagem, nao diagnostico.",
      severity: "warning",
    });
  if (volumeChange !== null && volumeChange > 10)
    alerts.push({
      title: "Progressao de volume elevada",
      detail: `Volume de corrida subiu ${Math.round(volumeChange)}% em janelas de 7 dias. Regra dos 10% e heuristica, nao previsao de lesao.`,
      severity: "warning",
    });
  if (acwr !== null && acwr > 1.5)
    alerts.push({
      title: "Aumento de carga",
      detail:
        "ACWR acima de 1,5. Revisar distribuicao da carga; nao estima risco individual de lesao.",
      severity: "warning",
    });
  if (!covered)
    alerts.push({
      title: "Historico insuficiente",
      detail: "Sincronize 28 dias completos para ACWR e comparacoes de volume.",
      severity: "info",
    });
  const efficiency = recent
    .filter(
      (a) =>
        running(a.type) && a.averageHR && a.averageSpeed && a.distance >= 1000,
    )
    .sort((a, b) => a.start.localeCompare(b.start))
    .map((a) => ({
      date: dayKey(new Date(a.start)),
      pace: 1000 / a.averageSpeed! / 60,
      hr: a.averageHR!,
    }));
  return {
    weeklyKm,
    totalSeconds: week.reduce((s, a) => s + a.duration, 0),
    acwr,
    loadBasis: vendorLoad
      ? "Carga Garmin (unidades do fornecedor)"
      : "Duracao em minutos (proxy)",
    volumeChange,
    consistency,
    alerts,
    weekly,
    efficiency,
  };
}
export function project(athlete: Athlete, weeks: number, now = new Date()) {
  const metrics = analyze(athlete, now);
  const eligible = metrics.efficiency;
  const pace =
    eligible.length >= 4
      ? eligible.reduce((s, a) => s + a.pace, 0) / eligible.length
      : null;
  // Scenario only: training consistency does not establish a physiological pace forecast.
  const growth = metrics.consistency >= 75 ? 0.02 : 0;
  return Array.from(
    { length: Math.max(4, Math.min(8, Math.round(weeks))) + 1 },
    (_, i) => ({
      week: i ? `S+${i}` : "Atual",
      volume: Number((metrics.weeklyKm * Math.pow(1 + growth, i)).toFixed(1)),
      pace,
    }),
  );
}
export function weeklyFeedback(athlete: Athlete, now = new Date()): string {
  const m = analyze(athlete, now);
  const h = athlete.health.find((h) => h.date === dayKey(now));
  return [
    `${athlete.name}, seu resumo dos ultimos 7 dias${athlete.demo ? " (dados simulados)" : ""}:`,
    `Corrida: ${m.weeklyKm.toFixed(1)} km. Tempo total: ${formatDuration(m.totalSeconds)}.`,
    `ACWR: ${m.acwr === null ? "historico insuficiente" : m.acwr.toFixed(2)}. Base: ${m.loadBasis}.`,
    h?.sleepScore != null
      ? `Sleep Score: ${h.sleepScore}/100.`
      : "Sono de hoje indisponivel.",
    ...m.alerts.map((a) => `${a.title}: ${a.detail}`),
    "Vamos ajustar os proximos treinos conforme sua recuperacao e percepcao de esforco. Indicadores de acompanhamento, nao diagnostico.",
  ].join("\n");
}
