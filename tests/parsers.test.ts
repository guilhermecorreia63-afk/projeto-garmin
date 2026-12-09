import { describe, expect, it } from "vitest";
import { parseActivity, parseHealth } from "../src/lib/garmin/parsers";
import { dailySleep, dailySummary, garminActivity } from "./fixtures";

describe("parseActivity", () => {
  it("interpreta o formato Garmin e timestamps GMT sem fuso como UTC", () => {
    const result = parseActivity(garminActivity());
    expect(result.id).toBe("9007199254740000");
    expect(result.start).toBe("2026-11-13T12:00:00.000Z");
    expect(result.type).toBe("running");
    expect(result.zones).toEqual([100, 200, 300, 400, 500]);
    expect(result.blocks).toEqual([
      { label: "LAP", duration: 750, distance: 2500, reps: null },
      { label: "Strength", duration: 120, distance: 0, reps: 10 },
    ]);
  });

  it("normaliza nulos, valores negativos e FC zero como ausentes", () => {
    const result = parseActivity(
      garminActivity({
        averageHR: 0,
        maxHR: -1,
        averageSpeed: null,
        aerobicTrainingEffect: -2,
        activityTrainingLoad: null,
        distance: -50,
        duration: null,
        hrTimeInZone_1: -1,
      }),
    );
    expect(result.averageHR).toBeNull();
    expect(result.maxHR).toBeNull();
    expect(result.averageSpeed).toBeNull();
    expect(result.aerobicEffect).toBeNull();
    expect(result.load).toBeNull();
    expect(result.distance).toBe(0);
    expect(result.duration).toBe(0);
    expect(result.zones[0]).toBeNull();
  });

  it("rejeita id numérico inseguro, entrada inválida e data inválida", () => {
    expect(() =>
      parseActivity(
        garminActivity({ activityId: Number.MAX_SAFE_INTEGER + 1 }),
      ),
    ).toThrow();
    expect(() =>
      parseActivity({ activityId: "x", startTimeGMT: "2026-11-13 12:00:00" }),
    ).toThrow();
    expect(() =>
      parseActivity(garminActivity({ startTimeGMT: "not-a-date" })),
    ).toThrow("Data de atividade invalida");
  });
});

describe("parseHealth", () => {
  it("aceita sono DTO direto e resumo diário com os campos observados", () => {
    expect(
      parseHealth("2026-11-13", dailySummary(), dailySleep()),
    ).toMatchObject({
      date: "2026-11-13",
      rhr: 55,
      rhr7: 50,
      batteryWake: 80,
      batteryNow: 60,
      batteryCharged: 40,
      batteryDrained: 3,
      batteryHigh: 82,
      batteryLow: 35,
      steps: 8000,
      dailyStepGoal: 10000,
      stress: 25,
      maxStress: 70,
      stressSeconds: 3000,
      activeSeconds: 5000,
      highlyActiveSeconds: 1200,
      activeCalories: 450,
      minHeartRate: 45,
      maxHeartRate: 180,
      sleepSeconds: 25200,
      deep: 3600,
      light: 7200,
      rem: 7200,
      sleepScore: 82,
    });
  });

  it("aceita o envelope dailySleepDTO e valores nulos/inválidos como ausentes", () => {
    const result = parseHealth(
      "2026-11-13",
      dailySummary({ restingHeartRate: -1, totalSteps: null }),
      {
        dailySleepDTO: dailySleep({
          sleepTimeSeconds: -1,
          sleepScores: { overall: { value: 101 } },
        }),
      },
    );
    expect(result.rhr).toBeNull();
    expect(result.steps).toBeNull();
    expect(result.sleepSeconds).toBeNull();
    expect(result.sleepScore).toBeNull();
    expect(parseHealth("2026-11-13", null, null).sleepSeconds).toBeNull();
  });

  it("rejeita divergência de data no resumo ou no sono", () => {
    expect(() =>
      parseHealth(
        "2026-11-13",
        dailySummary({ calendarDate: "2026-11-12" }),
        dailySleep(),
      ),
    ).toThrow("Resumo com data divergente");
    expect(() =>
      parseHealth(
        "2026-11-13",
        dailySummary(),
        dailySleep({ calendarDate: "2026-11-12" }),
      ),
    ).toThrow("Sono com data divergente");
  });
});
