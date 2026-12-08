"use client";
import {
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { dayKey, shiftDay } from "@/lib/dates";
type Activity = {
  id: string;
  type: string;
  start: string;
  distance: number;
  duration: number;
  movingTime?: number | null;
};
export default function AthleteEvolutionChart({
  activities,
}: {
  activities: Activity[];
}) {
  const today = dayKey(new Date());
  const weekday = Number(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Sao_Paulo",
      weekday: "short",
    }).format(new Date()),
  );
  const weekOffset =
    (
      { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 } as Record<
        string,
        number
      >
    )[
      new Intl.DateTimeFormat("en-US", {
        timeZone: "America/Sao_Paulo",
        weekday: "short",
      }).format(new Date())
    ] ?? 0;
  void weekday;
  const monday = shiftDay(today, -weekOffset);
  const dates = Array.from({ length: 8 }, (_, index) =>
    shiftDay(monday, (index - 7) * 7),
  );
  const points = dates.map((date) => {
    const end = shiftDay(date, 6);
    const runs = activities.filter(
      (a) =>
        /run|corrida|trail/i.test(a.type) &&
        a.distance > 0 &&
        dayKey(new Date(a.start), "America/Sao_Paulo") >= date &&
        dayKey(new Date(a.start), "America/Sao_Paulo") <= end,
    );
    const distance = runs.reduce((n, a) => n + a.distance, 0);
    const time = runs.reduce((n, a) => n + (a.movingTime ?? a.duration), 0);
    return {
      week: date,
      km: distance / 1000,
      pace: distance > 0 && time > 0 ? (time * 1000) / distance : null,
    };
  });
  const hasRuns = points.some((p) => p.km > 0);
  return (
    <div className="athlete-evolution">
      <div className="athlete-evolution-key">
        <span>Quilômetros por semana</span>
        <span>Ritmo médio (min/km)</span>
      </div>
      {hasRuns ? (
        <div
          className="athlete-evolution-chart"
          role="img"
          aria-label="Evolução de volume semanal e pace médio"
        >
          <ResponsiveContainer width="100%" height={280}>
            <ComposedChart
              data={points}
              margin={{ top: 8, right: 6, bottom: 5, left: 0 }}
            >
              <CartesianGrid
                strokeDasharray="3 3"
                stroke="#e6ebe1"
                vertical={false}
              />
              <XAxis
                dataKey="week"
                tickFormatter={(v) =>
                  new Date(`${v}T12:00:00Z`).toLocaleDateString("pt-BR", {
                    day: "2-digit",
                    month: "short",
                    timeZone: "UTC",
                  })
                }
                tick={{ fontSize: 9, fill: "#78846c" }}
                tickLine={false}
              />
              <YAxis
                yAxisId="volume"
                width={42}
                unit=" km"
                tick={{ fontSize: 9, fill: "#78846c" }}
              />
              <YAxis
                yAxisId="pace"
                orientation="right"
                width={48}
                reversed
                tickFormatter={(v) =>
                  `${Math.floor(v / 60)}:${String(Math.round(v % 60)).padStart(2, "0")}`
                }
                tick={{ fontSize: 9, fill: "#78846c" }}
              />
              <Tooltip
                labelFormatter={(v) =>
                  new Date(`${v}T12:00:00Z`).toLocaleDateString("pt-BR", {
                    day: "numeric",
                    month: "long",
                    timeZone: "UTC",
                  })
                }
                formatter={(value, name) =>
                  name === "Pace médio"
                    ? `${Math.floor(Number(value) / 60)}:${String(Math.round(Number(value) % 60)).padStart(2, "0")} min/km`
                    : `${Number(value).toFixed(1)} km`
                }
              />
              <Line
                yAxisId="volume"
                dataKey="km"
                name="Volume"
                stroke="#88b735"
                strokeWidth={2.5}
                dot={{ r: 3 }}
                connectNulls
              />
              <Line
                yAxisId="pace"
                dataKey="pace"
                name="Pace médio"
                stroke="#6f72d8"
                strokeWidth={2}
                dot={{ r: 3 }}
                connectNulls={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <p className="athlete-empty">
          Ainda não há corridas sincronizadas neste período para comparar.
        </p>
      )}
      <p>
        O gráfico compara volume e ritmo médio semanal. Mudanças de percurso,
        clima e intensidade influenciam o pace; a tendência não é uma previsão
        de prova.
      </p>
    </div>
  );
}
