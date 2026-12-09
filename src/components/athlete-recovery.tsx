"use client";
import {
  Battery,
  Footprints,
  Heart,
  Moon,
  Sparkles,
  Activity,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { dayKey } from "@/lib/dates";
export type AthleteHealth = {
  date: string;
  rhr: number | null;
  rhr7: number | null;
  batteryWake: number | null;
  batteryNow: number | null;
  batteryCharged?: number | null;
  batteryDrained?: number | null;
  batteryHigh?: number | null;
  batteryLow?: number | null;
  steps: number | null;
  dailyStepGoal?: number | null;
  stress: number | null;
  maxStress?: number | null;
  sleepSeconds: number | null;
  deep: number | null;
  light: number | null;
  rem: number | null;
  sleepScore: number | null;
  activeSeconds?: number | null;
  activeCalories?: number | null;
};
const n = (v: number | null | undefined, digits = 0) =>
  v == null || !Number.isFinite(v)
    ? "—"
    : v.toLocaleString("pt-BR", {
        maximumFractionDigits: digits,
        minimumFractionDigits: digits,
      });
const label = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "short",
    timeZone: "UTC",
  });
function mostRecent(rows: AthleteHealth[], field: keyof AthleteHealth) {
  return [...rows]
    .filter((row) => row[field] !== null && row[field] !== undefined)
    .sort((a, b) => b.date.localeCompare(a.date))[0];
}
export default function AthleteRecovery({
  health,
}: {
  health: AthleteHealth[];
}) {
  const rhr = mostRecent(health, "rhr"),
    battery =
      mostRecent(health, "batteryNow") ?? mostRecent(health, "batteryWake"),
    sleep =
      mostRecent(health, "sleepSeconds") ?? mostRecent(health, "sleepScore"),
    score = mostRecent(health, "sleepScore"),
    steps = mostRecent(health, "steps"),
    stress = mostRecent(health, "stress");
  const today = dayKey(new Date());
  const phases = [...health]
    .filter((d) => d.deep !== null || d.light !== null || d.rem !== null)
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-14)
    .map((d) => ({
      date: label(d.date),
      deep: d.deep === null ? null : d.deep / 3600,
      light: d.light === null ? null : d.light / 3600,
      rem: d.rem === null ? null : d.rem / 3600,
    }));
  const energy = [...health]
    .filter((d) => d.batteryWake !== null || d.batteryNow !== null)
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-14)
    .map((d) => ({
      date: label(d.date),
      wake: d.batteryWake,
      now: d.batteryNow,
      charged: d.batteryCharged,
      drained: d.batteryDrained,
    }));
  const cards = [
    {
      title: "FC de repouso",
      value: rhr ? `${n(rhr.rhr)} bpm` : "—",
      detail: rhr
        ? `${rhr.date === today ? "Hoje" : label(rhr.date)} · média 7 dias ${n(rhr.rhr7)} bpm`
        : "Sem registro recente",
      Icon: Heart,
      color: "coral",
    },
    {
      title: "Body Battery",
      value: battery
        ? `${n(battery.batteryNow ?? battery.batteryWake)} / 100`
        : "—",
      detail: battery
        ? `${battery.date === today ? "Hoje" : label(battery.date)} · acordou em ${n(battery.batteryWake)}${battery.batteryCharged != null ? ` · +${n(battery.batteryCharged)} carregada` : ""}${battery.batteryDrained != null ? ` · −${n(battery.batteryDrained)} usada` : ""}`
        : "Sem registro recente",
      Icon: Battery,
      color: "violet",
    },
    {
      title: "Sono",
      value:
        sleep?.sleepSeconds != null
          ? `${(sleep.sleepSeconds / 3600).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} h`
          : "—",
      detail: sleep
        ? `${label(sleep.date)} · profundo ${sleep.deep == null ? "—" : `${(sleep.deep / 3600).toFixed(1)} h`} · REM ${sleep.rem == null ? "—" : `${(sleep.rem / 3600).toFixed(1)} h`}`
        : "Sem registro recente",
      Icon: Moon,
      color: "blue",
    },
    {
      title: "Sleep Score",
      value: score ? `${n(score.sleepScore)} / 100` : "—",
      detail: score ? label(score.date) : "Sem registro recente",
      Icon: Sparkles,
      color: "violet",
    },
    {
      title: "Passos",
      value: steps ? n(steps.steps) : "—",
      detail: steps
        ? `${label(steps.date)}${steps.dailyStepGoal != null ? ` · meta ${n(steps.dailyStepGoal)}` : ""}`
        : "Sem registro recente",
      Icon: Footprints,
      color: "lime",
    },
    {
      title: "Estresse médio",
      value: stress ? n(stress.stress) : "—",
      detail: stress
        ? `${label(stress.date)}${stress.maxStress != null ? ` · máximo ${n(stress.maxStress)}` : ""}`
        : "Sem registro recente",
      Icon: Activity,
      color: "orange",
    },
  ];
  return (
    <div className="athlete-recovery">
      <div className="athlete-recovery-grid">
        {cards.map(({ title, value, detail, Icon, color }) => (
          <article className="athlete-recovery-card" key={title}>
            <span className={`athlete-recovery-icon ${color}`}>
              <Icon size={16} />
            </span>
            <small>{title}</small>
            <strong>{value}</strong>
            <span>{detail}</span>
          </article>
        ))}
      </div>
      <div className="athlete-recovery-charts">
        <article>
          <header>
            <strong>Fases do sono</strong>
            <span>horas por noite · datas com dados</span>
          </header>
          {phases.length ? (
            <div role="img" aria-label="Fases do sono profundo, leve e REM">
              <ResponsiveContainer width="100%" height={230}>
                <BarChart data={phases}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="date" tick={{ fontSize: 9 }} />
                  <YAxis unit=" h" tick={{ fontSize: 9 }} />
                  <Tooltip
                    formatter={(value) => [`${n(Number(value), 1)} h`]}
                  />
                  <Bar
                    dataKey="deep"
                    name="Profundo"
                    stackId="sleep"
                    fill="#8271e8"
                  />
                  <Bar
                    dataKey="light"
                    name="Leve"
                    stackId="sleep"
                    fill="#60a5fa"
                  />
                  <Bar
                    dataKey="rem"
                    name="REM"
                    stackId="sleep"
                    fill="#45c6b0"
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p>As fases do sono ainda não estão disponíveis.</p>
          )}
        </article>
        <article>
          <header>
            <strong>Energia Body Battery</strong>
            <span>ao acordar e medida recente · escala 0–100</span>
          </header>
          {energy.length ? (
            <div
              role="img"
              aria-label="Body Battery ao acordar e valor mais recente"
            >
              <ResponsiveContainer width="100%" height={230}>
                <LineChart data={energy}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="date" tick={{ fontSize: 9 }} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 9 }} />
                  <Tooltip />
                  <Line
                    dataKey="wake"
                    name="Ao acordar"
                    stroke="#8271e8"
                    connectNulls={false}
                  />
                  <Line
                    dataKey="now"
                    name="Mais recente"
                    stroke="#3982d1"
                    connectNulls={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p>O Body Battery ainda não tem histórico neste período.</p>
          )}
        </article>
      </div>
      <p className="athlete-recovery-note">
        Cada card indica a data da leitura disponível. A Garmin pode levar até o
        próximo ciclo de sincronização para fechar dados do dia atual; valores
        ausentes não são estimados.
      </p>
    </div>
  );
}
