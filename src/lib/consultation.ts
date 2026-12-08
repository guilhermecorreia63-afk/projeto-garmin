import type { Athlete, Activity, Health } from "./types";
import type {
  EvolutionPeriod,
  EvolutionReport,
  Schedule,
} from "./management-types";
import { attendance, getPlan } from "./attendance";
import { dayKey, shiftDay } from "./dates";

const valid = (s: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(s) &&
  !Number.isNaN(Date.parse(`${s}T12:00:00Z`)) &&
  new Date(`${s}T12:00:00Z`).toISOString().slice(0, 10) === s;
const todayKey = (now: Date) => dayKey(now);
const finite = (n: number | null | undefined): n is number =>
  typeof n === "number" && Number.isFinite(n) && n > 0;
const nonnegative = (n: number | null | undefined): n is number =>
  typeof n === "number" && Number.isFinite(n) && n >= 0;
const activityDay = (a: Activity) => {
  const date = new Date(a.start);
  return Number.isNaN(date.getTime()) ? "" : dayKey(date);
};

export function raceCountdown(
  date: string | null,
  now = new Date(),
): number | null {
  if (!date || !valid(date)) return null;
  return Math.ceil(
    (Date.parse(`${date}T12:00:00Z`) -
      Date.parse(`${todayKey(now)}T12:00:00Z`)) /
      86400000,
  );
}

export function physiologicalAlerts(
  athlete: Athlete,
  now = new Date(),
): { date: string; kind: string; title: string; detail: string }[] {
  const end = todayKey(now);
  const rows = athlete.health
    .filter((h) => valid(h.date) && h.date <= end)
    .slice()
    .sort((a, b) => a.date.localeCompare(b.date));
  const alerts: {
    date: string;
    kind: string;
    title: string;
    detail: string;
  }[] = [];
  for (let i = 1; i < rows.length; i++) {
    const prev = rows[i - 1],
      cur = rows[i];
    if (
      shiftDay(prev.date, 1) === cur.date &&
      finite(prev.sleepSeconds) &&
      finite(cur.sleepSeconds) &&
      prev.sleepSeconds < 21600 &&
      cur.sleepSeconds < 21600
    )
      alerts.push({
        date: cur.date,
        kind: "sleep",
        title: "Sono reduzido",
        detail: "Sono abaixo de 6 horas em duas datas consecutivas.",
      });
    if (
      shiftDay(prev.date, 1) === cur.date &&
      nonnegative(prev.batteryWake) &&
      nonnegative(cur.batteryWake) &&
      prev.batteryWake - cur.batteryWake >= 20
    )
      alerts.push({
        date: cur.date,
        kind: "battery",
        title: "Queda na Body Battery",
        detail:
          "A Body Battery ao acordar caiu 20 pontos ou mais em relação ao dia anterior.",
      });
  }
  for (const h of rows)
    if (finite(h.rhr) && finite(h.rhr7) && h.rhr > h.rhr7 + 5)
      alerts.push({
        date: h.date,
        kind: "rhr",
        title: "Frequência cardíaca de repouso elevada",
        detail: "FCR mais de 5 bpm acima da média de 7 dias.",
      });
  return alerts;
}

export function suggestions(
  athlete: Athlete,
  schedule: Schedule,
  now = new Date(),
): string[] {
  const end = todayKey(now);
  const start = shiftDay(end, -13);
  const activities = athlete.activities.filter((a) => {
    const date = activityDay(a);
    return (
      valid(date) &&
      date >= start &&
      date <= end &&
      getPlan(schedule, date).modality === "Corrida" &&
      /running|trail|treadmill|corrida/i.test(a.type)
    );
  });
  const measured = activities.filter(
    (a) => finite(a.duration) && a.duration > 0 && a.zones?.some(finite),
  );
  const high = measured.filter(
    (a) => ((a.zones[3] ?? 0) + (a.zones[4] ?? 0)) / a.duration >= 0.2,
  );
  const attendanceEntries = attendance(athlete, schedule, now, 56);
  const past = attendanceEntries.filter(
    (x) =>
      x.date < end &&
      x.status !== "sem_dados" &&
      x.plan.modality !== "Descanso",
  );
  const adherence = past.length
    ? past.filter((x) => x.status === "realizado").length / past.length
    : null;
  const health = athlete.health.find((h) => h.date === end);
  const goodRecovery =
    finite(health?.sleepSeconds) &&
    health.sleepSeconds >= 7 * 3600 &&
    finite(health?.batteryWake) &&
    health.batteryWake >= 60;
  return [
    high.length
      ? `Revise a distribuição de intensidade: ${high.length} sessão(ões) prescrita(s) como Corrida tiveram ao menos 20% do tempo em Z4/Z5. Confirme se o objetivo era leve ou intervalado e avalie contexto e terreno antes de reduzir a intensidade.`
      : measured.length
        ? "Nas corridas de rodagem com zonas registradas não houve evidência de 20% ou mais em Z4/Z5; isso não permite concluir sobre intensidade nas sessões sem zonas."
        : "Sem dados de zonas em corridas de rodagem nos últimos 14 dias; não é possível concluir sobre intensidade.",
    adherence !== null && adherence >= 0.8 && goodRecovery
      ? "A aderência e os indicadores recentes de recuperação estão favoráveis; considere progressão gradual, acompanhando a resposta."
      : adherence !== null
        ? `Aderência observada de ${Math.round(adherence * 100)}%; ajuste a carga de forma gradual conforme recuperação e contexto.`
        : "Sem dados suficientes de treinos prescritos cobertos para avaliar aderência e orientar progressão.",
    health && (finite(health.sleepSeconds) || nonnegative(health.batteryWake))
      ? "Use sono e Body Battery como contexto de bem-estar, não como diagnóstico; reavalie junto à percepção do atleta."
      : "Sem dados recentes suficientes de recuperação; não é possível concluir sobre prontidão.",
  ];
}

export function readiness(
  athlete: Athlete,
  now = new Date(),
): { score: number | null; label: string; reasons: string[] } {
  const today = todayKey(now);
  const start = shiftDay(today, -6);
  const h = athlete.health.filter(
    (x) => x.date >= start && x.date <= today && valid(x.date),
  );
  const sleep = h.filter((x) => finite(x.sleepSeconds));
  const battery = h.filter((x) => nonnegative(x.batteryWake));
  const rhr = h.filter((x) => finite(x.rhr) && finite(x.rhr7));
  const reasons: string[] = [];
  let score = 0,
    signals = 0;
  if (sleep.length) {
    const avg = sleep.reduce((s, x) => s + x.sleepSeconds!, 0) / sleep.length;
    score += avg >= 7 * 3600 ? 1 : avg < 6 * 3600 ? -1 : 0;
    signals++;
    reasons.push(
      `Sono médio observado: ${(avg / 3600).toFixed(1)} h (${sleep.length} dias).`,
    );
  }
  if (battery.length) {
    const avg =
      battery.reduce((s, x) => s + x.batteryWake!, 0) / battery.length;
    score += avg >= 60 ? 1 : avg < 30 ? -1 : 0;
    signals++;
    reasons.push(
      `Body Battery ao acordar média: ${avg.toFixed(0)} (${battery.length} dias).`,
    );
  }
  if (rhr.length) {
    const elevated = rhr.filter((x) => x.rhr! > x.rhr7! + 5).length;
    score += elevated ? -1 : 1;
    signals++;
    reasons.push(
      `FCR comparada à média de 7 dias em ${rhr.length} dias; ${elevated} acima de 5 bpm.`,
    );
  }
  if (signals < 2)
    return {
      score: null,
      label: "Dados insuficientes",
      reasons: [
        ...reasons,
        "Heurística não clínica: são necessários ao menos dois indicadores disponíveis.",
      ],
    };
  const normalized = Math.round((score / signals + 1) * 50);
  return {
    score: normalized,
    label:
      normalized >= 67
        ? "Indicadores favoráveis"
        : normalized >= 34
          ? "Indicadores mistos"
          : "Indicadores abaixo do habitual",
    reasons: [
      ...reasons,
      "Heurística não clínica; não representa diagnóstico nem previsão de lesão.",
    ],
  };
}

function period(
  athlete: Athlete,
  schedule: Schedule,
  start: string,
  end: string,
  now: Date,
): EvolutionPeriod {
  const activities = athlete.activities.filter((a) => {
    const d = activityDay(a);
    return (
      valid(d) &&
      d >= start &&
      d <= end &&
      /running|trail|treadmill|corrida/i.test(a.type)
    );
  });
  const km = activities
    .filter((a) => finite(a.distance))
    .reduce((s, a) => s + a.distance / 1000, 0);
  const timed = activities.filter(
    (a) => finite(a.distance) && finite(a.duration),
  );
  const distance = timed.reduce((s, a) => s + a.distance, 0);
  const duration = timed.reduce((s, a) => s + a.duration, 0);
  const hrRuns = timed.filter((a) => finite(a.averageHR));
  const hrDuration = hrRuns.reduce((s, a) => s + a.duration, 0);
  const coverageEnd =
    athlete.coverageEnd && athlete.coverageEnd < end
      ? athlete.coverageEnd
      : end;
  const coveredStart =
    athlete.coverageStart && athlete.coverageStart > start
      ? athlete.coverageStart
      : start;
  const covered =
    athlete.coverageStart && athlete.coverageEnd && coverageEnd >= coveredStart
      ? Math.max(
          0,
          Math.floor(
            (Date.parse(`${coverageEnd}T12:00:00Z`) -
              Date.parse(`${coveredStart}T12:00:00Z`)) /
              86400000,
          ) + 1,
        )
      : 0;
  const windowDays =
    Math.floor(
      (Date.parse(`${end}T12:00:00Z`) - Date.parse(`${start}T12:00:00Z`)) /
        86400000,
    ) + 1;
  const entries = attendance(
    athlete,
    schedule,
    new Date(`${shiftDay(end, 1)}T12:00:00Z`),
    windowDays + 1,
  ).filter(
    (x) =>
      x.date >= start &&
      x.date <= end &&
      x.date < todayKey(now) &&
      x.plan.modality !== "Descanso" &&
      x.status !== "sem_dados",
  );
  const completed = entries.filter((x) => x.status === "realizado").length;
  const days = Math.min(
    30,
    Math.max(
      0,
      Math.floor(
        (Date.parse(`${end}T12:00:00Z`) - Date.parse(`${start}T12:00:00Z`)) /
          86400000,
      ) + 1,
    ),
  );
  return {
    start,
    end,
    days,
    complete: covered >= 30,
    runningKm: km,
    pace: distance > 0 ? duration / 60 / (distance / 1000) : null,
    averageHR:
      hrDuration > 0
        ? hrRuns.reduce((s, a) => s + a.averageHR! * a.duration, 0) / hrDuration
        : null,
    efficiency:
      hrDuration > 0
        ? timed
            .filter((a) => finite(a.averageHR))
            .reduce(
              (s, a) =>
                s +
                (((a.distance / a.duration) * 3.6) / a.averageHR!) * a.duration,
              0,
            ) / hrDuration
        : null,
    attendance: entries.length ? (completed / entries.length) * 100 : null,
    prescribed: entries.length,
    completed,
  };
}

export function evolutionReport(
  athlete: Athlete,
  schedule: Schedule,
  now = new Date(),
): EvolutionReport {
  const today = todayKey(now);
  const dates = athlete.activities.map(activityDay).filter(valid).sort();
  if (!dates.length && !athlete.coverageStart)
    return {
      first: null,
      last: null,
      overlapping: false,
      caveats: [
        "Sem histórico sincronizado para comparar períodos. Cadastre a chave e sincronize o aluno.",
      ],
    };
  const availableStart = athlete.coverageStart ?? dates[0] ?? today;
  const availableEnd =
    athlete.coverageEnd && athlete.coverageEnd < today
      ? athlete.coverageEnd
      : today;
  const firstStart = availableStart;
  const firstEnd = shiftDay(firstStart, 29);
  const lastEnd = availableEnd;
  const lastStart = shiftDay(lastEnd, -29);
  const first =
    firstStart <= availableEnd
      ? period(
          athlete,
          schedule,
          firstStart,
          firstEnd < availableEnd ? firstEnd : availableEnd,
          now,
        )
      : null;
  const last =
    lastEnd >= availableStart
      ? period(
          athlete,
          schedule,
          lastStart > availableStart ? lastStart : availableStart,
          lastEnd,
          now,
        )
      : null;
  const overlapping = !!first && !!last && first.end >= last.start;
  const caveats = [
    "Volume inclui apenas atividades de corrida; pace é ponderado por distância e duração.",
    "FC média é ponderada pela duração das corridas com FC; eficiência é a média ponderada por duração da velocidade em km/h dividida pela FC (bpm). Intensidade e relevo afetam a comparação e não provam melhora.",
    "Percentual de aderência considera apenas treinos prescritos passados cobertos; hoje e datas anteriores ao início efetivo são excluídos.",
  ];
  if (overlapping)
    caveats.push(
      "Janelas históricas sobrepostas por haver menos de 60 dias disponíveis (overlapping: true); não interprete como comparação independente.",
    );
  if ((first && !first.complete) || (last && !last.complete))
    caveats.push(
      "Janela parcial: cobertura inferior a 30 dias; diferenças não demonstram melhora.",
    );
  if (first && last && (!first.complete || !last.complete))
    caveats.push(
      "Comparação incompleta: períodos parciais não sustentam conclusão de melhora.",
    );
  return { first, last, overlapping, caveats };
}
