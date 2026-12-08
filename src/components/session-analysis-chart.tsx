"use client";

import {
  Area,
  ComposedChart,
  Line,
  ResponsiveContainer,
  XAxis,
  YAxis,
  Tooltip,
} from "recharts";
import type { SessionAnalysis } from "../lib/session-analysis";

export function SessionAnalysisChart({
  analysis,
  className,
}: {
  analysis: SessionAnalysis;
  className?: string;
}) {
  const points = analysis.graph.filter(
    (point) =>
      point.realPace !== null ||
      point.paceMinTarget !== null ||
      point.paceMaxTarget !== null,
  );
  if (points.length === 0)
    return (
      <div className={className} role="status">
        Sem dados de ritmo para comparar com os blocos planejados.
      </div>
    );
  const paceValues = points
    .flatMap((point) => [
      point.realPace,
      point.paceMinTarget,
      point.paceMaxTarget,
    ])
    .filter((value): value is number => value !== null);
  const min = Math.max(0, Math.min(...paceValues) * 0.9);
  const max = Math.max(...paceValues) * 1.1;
  return (
    <div
      className={className}
      role="img"
      aria-label="Gráfico de ritmo real por bloco comparado à faixa de ritmo planejada"
    >
      <ResponsiveContainer width="100%" height={280}>
        <ComposedChart
          data={points}
          margin={{ top: 12, right: 16, bottom: 8, left: 8 }}
        >
          <XAxis dataKey="block" tick={{ fontSize: 12 }} />
          <YAxis
            reversed
            domain={[min, max]}
            tickFormatter={(value: number) =>
              `${Math.floor(value)}:${String(Math.round((value % 1) * 60)).padStart(2, "0")}`
            }
            label={{
              value: "Ritmo (min/km)",
              angle: -90,
              position: "insideLeft",
            }}
          />
          <Tooltip
            formatter={(value) =>
              typeof value === "number"
                ? `${Math.floor(value)}:${String(Math.round((value % 1) * 60)).padStart(2, "0")} min/km`
                : "Sem dado"
            }
          />
          <Area
            dataKey="targetRange"
            name="Faixa planejada"
            type="monotone"
            stroke="#16a34a"
            strokeOpacity={0.65}
            fill="#16a34a"
            fillOpacity={0.2}
            connectNulls={false}
          />
          <Line
            type="monotone"
            dataKey="realPace"
            name="Ritmo real"
            stroke="#2563eb"
            strokeWidth={2}
            connectNulls={false}
            dot={{ r: 4 }}
            activeDot={{ r: 6 }}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
