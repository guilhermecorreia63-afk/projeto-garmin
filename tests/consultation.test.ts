import { describe, expect, it } from "vitest";
import {
  evolutionReport,
  physiologicalAlerts,
  raceCountdown,
  readiness,
  suggestions,
} from "../src/lib/consultation";
import { defaultSchedule } from "../src/lib/attendance";
import type { Athlete } from "../src/lib/types";

const athlete: Athlete = {
  id: "a",
  name: "Ana",
  profile: "",
  demo: false,
  activities: [],
  health: [],
  coverageStart: "2025-01-01",
  coverageEnd: "2025-02-28",
};

describe("consultation domain", () => {
  it("inclui o primeiro e ultimo dia passado de cada periodo na taxa de presenca", () => {
    const schedule = defaultSchedule("2025-01-01");
    for (const day of Object.keys(schedule.week))
      schedule.week[day] = {
        modality: "Corrida",
        distanceKm: null,
        durationMinutes: null,
      };
    const report = evolutionReport(
      { ...athlete, coverageEnd: "2025-03-31" },
      schedule,
      new Date("2025-03-31T12:00:00Z"),
    );
    expect(report.first?.prescribed).toBe(30);
    expect(report.last?.prescribed).toBe(29);
    expect(report.first?.attendance).toBe(0);
  });
  it("nao inventa comparacoes antes da primeira sincronizacao", () => {
    const result = evolutionReport(
      { ...athlete, coverageStart: null, coverageEnd: null },
      defaultSchedule(),
      new Date("2025-03-31T12:00:00Z"),
    );
    expect(result.first).toBeNull();
    expect(result.last).toBeNull();
  });
  it("counts race dates strictly without normalizing impossible calendar dates", () => {
    expect(
      raceCountdown("2025-02-31", new Date("2025-02-01T12:00:00Z")),
    ).toBeNull();
    expect(raceCountdown("2025-02-03", new Date("2025-02-01T12:00:00Z"))).toBe(
      2,
    );
  });
  it("detects consecutive short sleep, RHR deviation and battery drops by date", () => {
    const health = ["2025-02-01", "2025-02-02"].map((date, i) => ({
      date,
      rhr: i ? 70 : 60,
      rhr7: 60,
      batteryWake: i ? 50 : 75,
      batteryNow: null,
      steps: null,
      stress: null,
      sleepSeconds: 5 * 3600,
      deep: null,
      light: null,
      rem: null,
      sleepScore: null,
    }));
    expect(
      physiologicalAlerts(
        { ...athlete, health },
        new Date("2025-02-03T12:00:00Z"),
      ).map((x) => x.kind),
    ).toEqual(["sleep", "battery", "rhr"]);
  });
  it("treats zero Body Battery as a measured value", () => {
    const health = ["2025-02-01", "2025-02-02"].map((date, i) => ({
      date,
      rhr: null,
      rhr7: null,
      batteryWake: i ? 0 : 95,
      batteryNow: null,
      steps: null,
      stress: null,
      sleepSeconds: null,
      deep: null,
      light: null,
      rem: null,
      sleepScore: null,
    }));
    expect(
      physiologicalAlerts(
        { ...athlete, health },
        new Date("2025-02-03T12:00:00Z"),
      ).some((x) => x.kind === "battery"),
    ).toBe(true);
    expect(
      readiness(
        { ...athlete, health },
        new Date("2025-02-02T12:00:00Z"),
      ).reasons.join(" "),
    ).toContain("Body Battery");
  });
  it("returns three evidence-based suggestions and explains insufficient readiness", () => {
    expect(
      suggestions(
        athlete,
        defaultSchedule("2025-01-01"),
        new Date("2025-02-01T12:00:00Z"),
      ),
    ).toHaveLength(3);
    expect(readiness(athlete).score).toBeNull();
  });
  it("checks Z4/Z5 only on prescribed Corrida days and does not call missing zones adequate", () => {
    const run = {
      id: "run",
      name: "run",
      type: "running",
      start: "2025-01-31T12:00:00Z",
      distance: 5000,
      duration: 1800,
      averageHR: 150,
      maxHR: null,
      averageSpeed: null,
      aerobicEffect: null,
      anaerobicEffect: null,
      load: null,
      zones: [0, 0, 400, 0, 0],
      cadence: null,
      verticalOscillation: null,
      groundContactTime: null,
      sets: null,
      reps: null,
      blocks: [],
    };
    const schedule = defaultSchedule("2025-01-01");
    const athleteWithRun = { ...athlete, activities: [run] };
    expect(
      suggestions(
        athleteWithRun,
        schedule,
        new Date("2025-01-31T12:00:00Z"),
      )[0],
    ).toContain("20%");
    expect(
      suggestions(
        {
          ...athlete,
          activities: [{ ...run, zones: [null, null, null, null, null] }],
        },
        schedule,
        new Date("2025-01-31T12:00:00Z"),
      )[0],
    ).toContain("Sem dados");
  });
  it("reports period coverage and caveats rather than claiming improvement", () => {
    const report = evolutionReport(
      { ...athlete, coverageStart: "2025-02-01" },
      defaultSchedule("2025-01-01"),
      new Date("2025-03-20T12:00:00Z"),
    );
    expect(report.first?.complete).toBe(false);
    expect(report.last?.complete).toBe(false);
    expect(report.caveats.some((x) => x.includes("parcial"))).toBe(true);
  });
  it("compares first historical 30 days with the latest 30 and marks four-day overlap at 56 days", () => {
    const start = new Date("2025-01-01T12:00:00Z");
    const end = new Date(start.getTime() + 55 * 86400000)
      .toISOString()
      .slice(0, 10);
    const report = evolutionReport(
      { ...athlete, coverageStart: "2025-01-01", coverageEnd: end },
      defaultSchedule("2025-04-01"),
      new Date(`${end}T12:00:00Z`),
    );
    expect(report.first).toMatchObject({
      start: "2025-01-01",
      days: 30,
      complete: true,
    });
    expect(report.last?.start).toBe("2025-01-27");
    expect(report.overlapping).toBe(true);
    expect(report.caveats.join(" ")).toContain("sobrepostas");
  });
  it("keeps history independent of the schedule effective date and separates 90-day windows", () => {
    const end = "2025-03-31";
    const report = evolutionReport(
      { ...athlete, coverageStart: "2025-01-01", coverageEnd: end },
      defaultSchedule("2025-03-31"),
      new Date(`${end}T12:00:00Z`),
    );
    expect(report.first?.start).toBe("2025-01-01");
    expect(report.last?.start).toBe("2025-03-02");
    expect(report.overlapping).toBe(false);
    expect(report.first?.complete).toBe(true);
  });
  it("does not infer current readiness from old readings", () => {
    const health = [
      {
        date: "2025-01-01",
        rhr: 55,
        rhr7: 56,
        batteryWake: 80,
        batteryNow: null,
        steps: null,
        stress: null,
        sleepSeconds: 8 * 3600,
        deep: null,
        light: null,
        rem: null,
        sleepScore: null,
      },
    ];
    expect(
      readiness({ ...athlete, health }, new Date("2025-03-01T12:00:00Z")).score,
    ).toBeNull();
  });
});
