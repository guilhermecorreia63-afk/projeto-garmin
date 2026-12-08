"use client";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { GoalProgress, SharedGoalProgress } from "@/lib/goals";
export default function GoalProgressChart({
  progress,
}: {
  progress:
    | Pick<GoalProgress, "goal" | "points">
    | Pick<SharedGoalProgress, "goal" | "points">;
}) {
  const distance = progress.goal.goalType === "distance";
  const points = progress.points;
  return (
    <div
      className="goal-chart"
      role="img"
      aria-label={
        distance
          ? "Progresso acumulado em quilômetros: realizado versus trajetória planejada"
          : "Sessões realizadas versus frequência planejada"
      }
    >
      <ResponsiveContainer width="100%" height={220}>
        <LineChart
          data={points}
          margin={{ top: 10, right: 12, bottom: 4, left: 0 }}
        >
          <CartesianGrid
            strokeDasharray="3 3"
            stroke="var(--chart-grid)"
            vertical={false}
          />
          <XAxis
            dataKey="date"
            tickFormatter={(v) =>
              new Date(`${v}T12:00:00Z`).toLocaleDateString("pt-BR", {
                day: "2-digit",
                month: "short",
                timeZone: "UTC",
              })
            }
            tick={{ fill: "var(--chart-text)", fontSize: 10 }}
            tickLine={false}
            axisLine={false}
          />
          <YAxis
            unit={distance ? " km" : " treinos"}
            width={55}
            tick={{ fill: "var(--chart-text)", fontSize: 10 }}
            tickLine={false}
            axisLine={false}
          />
          <Tooltip
            labelFormatter={(v) =>
              new Date(`${v}T12:00:00Z`).toLocaleDateString("pt-BR", {
                day: "numeric",
                month: "long",
                timeZone: "UTC",
              })
            }
            formatter={(value) => [
              `${Number(value).toFixed(distance ? 1 : 0)} ${distance ? "km" : "treinos"}`,
            ]}
          />
          <Line
            type="monotone"
            dataKey="expected"
            name="Trajetória esperada"
            stroke="#8994a3"
            strokeDasharray="5 4"
            dot={false}
            connectNulls={false}
          />
          <Line
            type="monotone"
            dataKey="actual"
            name="Realizado"
            stroke="#91bd37"
            strokeWidth={3}
            dot={{ r: 3 }}
            connectNulls={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
