import { describe, expect, it } from "vitest";
import {
  analyze,
  formatPace,
  project,
  weeklyFeedback,
} from "../src/lib/metrics";
import { activity, athlete, health } from "./fixtures";

const now = new Date("2026-11-13T12:00:00.000Z");
const dateDaysAgo = (days: number) =>
  new Date(
    Date.parse("2026-11-13T12:00:00.000Z") - days * 86400000,
  ).toISOString();

describe("analyze", () => {
  it("calcula ACWR como carga aguda de 7 dias dividida pela média das 4 semanas", () => {
    const activities = [
      activity({ start: dateDaysAgo(1), load: 40 }),
      activity({ start: dateDaysAgo(10), load: 20 }),
    ];
    expect(analyze(athlete(activities), now).acwr).toBeCloseTo(
      40 / ((40 + 20) / 4),
    );
    expect(
      analyze(athlete([activity({ start: dateDaysAgo(1), load: 100 })]), now)
        .acwr,
    ).toBe(4);
    expect(
      analyze(athlete([activity({ start: dateDaysAgo(7), load: 100 })]), now)
        .acwr,
    ).toBe(0);
  });

  it("usa duração como proxy em todas as atividades se alguma carga Garmin faltar", () => {
    const result = analyze(
      athlete([
        activity({ start: dateDaysAgo(1), duration: 600, load: 100 }),
        activity({ start: dateDaysAgo(10), duration: 300, load: null }),
      ]),
      now,
    );
    expect(result.loadBasis).toBe("Duracao em minutos (proxy)");
    expect(result.acwr).toBeCloseTo(10 / ((10 + 5) / 4));
  });

  it("não calcula ACWR sem cobertura ou quando a carga crônica é zero", () => {
    expect(
      analyze(athlete([activity()], { coverageStart: null }), now).acwr,
    ).toBeNull();
    expect(analyze(athlete([activity({ load: 0 })]), now).acwr).toBeNull();
    expect(analyze(athlete(), now).acwr).toBeNull();
  });

  it("mantem limites ACWR e volume sem alertas indevidos nos valores exatos", () => {
    for (const ratio of [0.8, 1.3, 1.5]) {
      const result = analyze(
        athlete([
          activity({
            start: dateDaysAgo(1),
            load: ratio * 25,
            distance: 11000,
          }),
          activity({
            start: dateDaysAgo(8),
            load: 100 - ratio * 25,
            distance: 10000,
          }),
        ]),
        now,
      );
      expect(result.acwr).toBeCloseTo(ratio);
      expect(result.volumeChange).toBeCloseTo(10);
      expect(result.alerts.some((a) => a.title === "Aumento de carga")).toBe(
        false,
      );
      expect(
        result.alerts.some((a) => a.title === "Progressao de volume elevada"),
      ).toBe(false);
    }
    const elevated = analyze(
      athlete([
        activity({ start: dateDaysAgo(1), load: 40 }),
        activity({ start: dateDaysAgo(8), load: 60 }),
      ]),
      now,
    );
    expect(elevated.acwr).toBe(1.6);
    expect(elevated.alerts.some((a) => a.title === "Aumento de carga")).toBe(
      true,
    );
  });

  it("aplica limiares estritos para RHR, sono e progressão de volume", () => {
    const runs = [
      activity({ start: dateDaysAgo(1), distance: 10000 }),
      activity({ start: dateDaysAgo(8), distance: 10000 }),
    ];
    const exact = analyze(
      athlete(runs, {
        health: [health({ rhr: 55, rhr7: 50, sleepSeconds: 6 * 3600 })],
      }),
      now,
    );
    expect(exact.alerts.some((a) => a.title === "Sinal de fadiga")).toBe(false);
    expect(exact.alerts.some((a) => a.title === "Sono reduzido")).toBe(false);
    expect(
      exact.alerts.some((a) => a.title === "Progressao de volume elevada"),
    ).toBe(false);
    const overRuns = [
      activity({ start: dateDaysAgo(1), distance: 11100 }),
      activity({ start: dateDaysAgo(8), distance: 10000 }),
    ];
    const over = analyze(
      athlete(overRuns, {
        health: [health({ rhr: 56, rhr7: 50, sleepSeconds: 6 * 3600 - 1 })],
      }),
      now,
    );
    expect(over.alerts.map((a) => a.title)).toEqual(
      expect.arrayContaining([
        "Sinal de fadiga",
        "Sono reduzido",
        "Progressao de volume elevada",
      ]),
    );
  });

  it("separa atividade do dia local brasileiro mesmo quando seu instante é GMT", () => {
    const result = analyze(
      athlete([activity({ start: "2026-11-13T02:30:00.000Z" })]),
      now,
    );
    expect(result.weeklyKm).toBe(5);
    expect(result.totalSeconds).toBe(1500);
  });
});

describe("projeção e feedback", () => {
  it("limita projeções a 4-8 semanas e omite pace com menos de quatro corridas", () => {
    const fourWeeks = project(athlete([activity()]), 2, now);
    const eightWeeks = project(athlete([activity()]), 20, now);
    expect(fourWeeks).toHaveLength(5);
    expect(eightWeeks).toHaveLength(9);
    expect(fourWeeks.every((point) => point.pace === null)).toBe(true);
    const eligible = athlete(
      Array.from({ length: 4 }, (_, i) =>
        activity({ id: String(i), start: dateDaysAgo(i + 1) }),
      ),
    );
    expect(project(eligible, 4, now)[0].pace).toBeCloseTo(1000 / 3.333 / 60);
  });

  it("formata números finitos e não produz NaN ou Infinity no feedback", () => {
    expect(formatPace(null)).toBe("--");
    expect(formatPace(0)).toBe("--");
    expect(formatPace(Number.POSITIVE_INFINITY)).toBe("--");
    expect(formatPace(3.333)).toMatch(/^5:\d{2}$/);
    const feedback = weeklyFeedback(
      athlete([activity({ averageSpeed: Number.NaN, load: null })], {
        health: [],
      }),
      now,
    );
    expect(feedback).not.toMatch(/NaN|Infinity/);
  });
});
