import { describe, expect, it } from "vitest";
import {
  calculateGoalProgress,
  type AthleteGoal,
  type GoalActivity,
} from "../src/lib/goals";
import { defaultSchedule } from "../src/lib/attendance";
const schedule = defaultSchedule("2026-01-01");
const goal = (overrides: Partial<AthleteGoal> = {}): AthleteGoal => ({
  id: "goal-1",
  athleteId: "athlete-1",
  title: "200 km",
  goalType: "distance",
  startDate: "2026-01-01",
  endDate: "2026-01-28",
  targetDistanceM: 200000,
  targetSessionsPerWeek: 4,
  raceName: null,
  raceDate: null,
  raceDistanceM: null,
  targetPaceSPerKm: null,
  status: "active",
  createdAt: "2025-12-01T00:00:00Z",
  updatedAt: "2025-12-01T00:00:00Z",
  ...overrides,
});
const activity = (
  id: string,
  sport: string,
  date: string,
  distanceM: number,
  movingS = distanceM / 3,
): GoalActivity => ({
  id,
  sport,
  startedAt: `${date}T12:00:00Z`,
  distanceM,
  movingS,
});
describe("progresso de metas a partir das corridas sincronizadas", () => {
  it("soma corridas deduplicadas no período e ignora força, ciclismo e distância inválida", () => {
    const source = [
      activity("r1", "running", "2026-01-02", 10000),
      activity("r2", "Run", "2026-01-08", 8000),
      activity("r2", "Run", "2026-01-08", 8000),
      activity("s", "strength", "2026-01-09", 20000),
      activity("c", "cycling", "2026-01-10", 30000),
      activity("z", "running", "2026-01-11", 0),
      activity("old", "running", "2025-12-31", 99000),
      activity("future", "running", "2026-01-16", 12000),
    ];
    const p = calculateGoalProgress(
      goal(),
      source,
      schedule,
      new Date("2026-01-15T18:00:00Z"),
      "America/Sao_Paulo",
    );
    expect(p.actualDistanceM).toBe(18000);
    expect(p.actualSessions).toBe(2);
    expect(p.targetSessions).toBe(16);
    expect(p.remainingSessions).toBe(14);
    expect(p.expectedDistanceM).toBeCloseTo(107142.857);
    expect(p.status).toBe("behind");
    expect(p.requiredMPerRemainingSession).toBeCloseTo(13000);
  });
  it("converte o início UTC para o dia local e inclui os dois limites de data", () => {
    const p = calculateGoalProgress(
      goal({ startDate: "2026-01-01", endDate: "2026-01-02" }),
      [activity("boundary", "running", "2026-01-02", 7500)],
      schedule,
      new Date("2026-01-03T01:00:00Z"),
      "America/Sao_Paulo",
    );
    expect(p.actualDistanceM).toBe(7500);
    expect(p.daysElapsed).toBe(2);
    expect(p.daysRemaining).toBe(0);
  });
  it("usa o número configurado de sessões por semana, com trajetória e sessões restantes", () => {
    const p = calculateGoalProgress(
      goal({
        goalType: "frequency",
        targetDistanceM: null,
        targetSessionsPerWeek: 3,
        startDate: "2026-01-01",
        endDate: "2026-01-14",
      }),
      [
        activity("a", "running", "2026-01-02", 4000),
        activity("b", "trail_running", "2026-01-05", 5000),
      ],
      schedule,
      new Date("2026-01-07T15:00:00Z"),
    );
    expect(p.targetSessions).toBe(6);
    expect(p.actualSessions).toBe(2);
    expect(p.remainingSessions).toBe(4);
    expect(p.expectedSessions).toBe(3);
    expect(p.status).toBe("on-track");
    expect(p.points.length).toBe(3);
    expect(p.points.at(-1)?.expected).toBeCloseTo(6);
  });
  it("não encerra corrida em vista quando frequência semanal é cumprida antes da prova", () => {
    const p = calculateGoalProgress(
      goal({
        goalType: "race",
        targetDistanceM: null,
        targetSessionsPerWeek: 2,
        raceName: "Meia local",
        raceDate: "2026-02-01",
        endDate: "2026-02-01",
      }),
      [
        activity("a", "running", "2026-01-02", 5000),
        activity("b", "running", "2026-01-03", 5000),
        activity("c", "running", "2026-01-04", 5000),
      ],
      schedule,
      new Date("2026-01-05T12:00:00Z"),
    );
    expect(p.status).not.toBe("complete");
    expect(p.raceDays).toBe(27);
  });
  it("encerra a prova após a data sem alegar que o atleta participou", () => {
    const p = calculateGoalProgress(
      goal({
        goalType: "race",
        targetDistanceM: null,
        targetSessionsPerWeek: 4,
        raceDate: "2026-01-10",
        endDate: "2026-01-10",
      }),
      [],
      schedule,
      new Date("2026-01-11T12:00:00Z"),
    );
    expect(p.status).toBe("expired");
  });
  it("sugere revisão quando há saldo e nenhuma sessão prevista restante, sem empurrar carga", () => {
    const p = calculateGoalProgress(
      goal({ endDate: "2026-01-01", targetSessionsPerWeek: 1 }),
      [activity("short", "running", "2026-01-01", 5000)],
      schedule,
      new Date("2026-01-01T12:00:00Z"),
    );
    expect(p.status).toBe("behind");
    expect(p.remainingSessions).toBe(0);
    expect(p.requiredMPerRemainingSession).toBeNull();
    expect(p.guidance).toContain("sem sessões previstas restantes");
  });
  it("falha com intervalos de calendário inválidos", () => {
    expect(() =>
      calculateGoalProgress(
        goal({ startDate: "2026-01-31", endDate: "2026-01-01" }),
        [],
        schedule,
      ),
    ).toThrow("Período da meta inválido");
  });
  it("calcula pace recente somente das corridas com tempo móvel e ignora fonte sem movimento", () => {
    const p = calculateGoalProgress(
      goal({ goalType: "race", targetDistanceM: null, raceDate: "2026-02-01" }),
      [
        activity("a", "running", "2026-01-02", 5000, 1500),
        activity("b", "running", "2026-01-04", 5000, 0),
      ],
      schedule,
      new Date("2026-01-05T12:00:00Z"),
    );
    expect(p.recentAveragePaceSPerKm).toBe(300);
  });
});
