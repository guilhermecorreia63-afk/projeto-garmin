"use client";
import { useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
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
type Modality = "all" | "run" | "strength" | "swim" | "ride";
type Metric = "distance" | "time";
const matches = (type: string, modality: Modality) =>
  modality === "all" ||
  (modality === "run" && /run|corrida|trail/i.test(type)) ||
  (modality === "strength" && /strength|força|weight/i.test(type)) ||
  (modality === "swim" && /swim|natação/i.test(type)) ||
  (modality === "ride" && /ride|cycl|bike|ciclismo/i.test(type));
export default function AthleteTrainingChart({
  activities,
}: {
  activities: Activity[];
}) {
  const [modality, setModality] = useState<Modality>("all"),
    [metric, setMetric] = useState<Metric>("distance");
  const today = dayKey(new Date());
  const start = shiftDay(today, -55);
  const points = Array.from({ length: 8 }, (_, week) => {
    const from = shiftDay(start, week * 7);
    const to = shiftDay(from, 6);
    const items = activities.filter(
      (activity) =>
        matches(activity.type, modality) &&
        (() => {
          const parsed = Date.parse(activity.start);
          if (!Number.isFinite(parsed)) return false;
          const date = dayKey(new Date(parsed));
          return date >= from && date <= to;
        })(),
    );
    return {
      week: `${new Date(`${from}T12:00:00Z`).toLocaleDateString("pt-BR", { day: "2-digit", month: "short", timeZone: "UTC" })}`,
      value:
        metric === "distance"
          ? items.reduce(
              (sum, activity) => sum + Math.max(0, activity.distance),
              0,
            ) / 1000
          : items.reduce(
              (sum, activity) =>
                sum + Math.max(0, activity.movingTime ?? activity.duration),
              0,
            ) / 3600,
      count: items.length,
    };
  });
  const hasData = points.some((point) => point.count > 0);
  const modalityLabel: Record<Modality, string> = {
    all: "Todas",
    run: "Corrida",
    strength: "Força",
    swim: "Natação",
    ride: "Ciclismo",
  };
  return (
    <section className="athlete-training-chart">
      <header>
        <div>
          <span>ÚLTIMAS 8 SEMANAS</span>
          <h3>Treinos por modalidade</h3>
          <small>
            Dados sincronizados · atualizados ao recarregar após uma
            sincronização
          </small>
        </div>
        <div
          className="athlete-training-metric"
          role="group"
          aria-label="Métrica do gráfico"
        >
          <button
            aria-pressed={metric === "distance"}
            onClick={() => setMetric("distance")}
          >
            Km
          </button>
          <button
            aria-pressed={metric === "time"}
            onClick={() => setMetric("time")}
          >
            Tempo
          </button>
        </div>
      </header>
      <div
        className="athlete-training-filters"
        role="group"
        aria-label="Modalidade do gráfico"
      >
        {(["all", "run", "strength", "swim", "ride"] as Modality[]).map(
          (value) => (
            <button
              key={value}
              aria-pressed={modality === value}
              onClick={() => setModality(value)}
            >
              {modalityLabel[value]}
            </button>
          ),
        )}
      </div>
      {hasData ? (
        <div
          className="athlete-training-bars"
          role="img"
          aria-label={`Barras de ${metric === "distance" ? "quilômetros" : "horas"} por semana para ${modalityLabel[modality]}`}
        >
          <ResponsiveContainer width="100%" height={250}>
            <BarChart
              data={points}
              margin={{ top: 8, right: 12, bottom: 8, left: 0 }}
            >
              <CartesianGrid
                strokeDasharray="3 3"
                vertical={false}
                stroke="#e5ebe0"
              />
              <XAxis
                dataKey="week"
                tick={{ fontSize: 9, fill: "#78846c" }}
                tickLine={false}
              />
              <YAxis
                width={42}
                unit={metric === "distance" ? " km" : " h"}
                tick={{ fontSize: 9, fill: "#78846c" }}
                tickLine={false}
              />
              <Tooltip
                formatter={(value) => [
                  `${Number(value).toFixed(1)} ${metric === "distance" ? "km" : "h"}`,
                  metric === "distance" ? "Distância" : "Tempo ativo",
                ]}
              />
              <Bar
                dataKey="value"
                name={metric === "distance" ? "Distância" : "Tempo ativo"}
                fill="#91bd37"
                radius={[5, 5, 0, 0]}
                maxBarSize={42}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <p className="athlete-empty">
          Sem treinos nessa modalidade nas últimas oito semanas.
        </p>
      )}
    </section>
  );
}
