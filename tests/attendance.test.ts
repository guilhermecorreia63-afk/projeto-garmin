import { describe, expect, it } from "vitest";
import {
  attendance,
  defaultSchedule,
  getPlan,
  reschedule,
  whatsappLink,
} from "../src/lib/attendance";
import type { Athlete } from "../src/lib/types";
import type { AthleteProfile } from "../src/lib/management-types";

const athlete: Athlete = {
  id: "a",
  name: "Ana",
  profile: "",
  demo: false,
  activities: [],
  health: [],
  coverageStart: "2025-01-01",
  coverageEnd: "2025-01-31",
};

describe("attendance domain", () => {
  it("preserva metas em movimentos encadeados e permite desfazer uma troca", () => {
    const schedule = defaultSchedule("2025-01-01");
    schedule.exceptions["2025-01-06"] = {
      modality: "Corrida",
      distanceKm: 8,
      durationMinutes: 45,
    };
    const once = reschedule(schedule, "2025-01-06", "2025-01-07", "move");
    const twice = reschedule(once, "2025-01-07", "2025-01-09", "move");
    expect(twice.exceptions["2025-01-09"]).toMatchObject({
      modality: "Corrida",
      distanceKm: 8,
      durationMinutes: 45,
    });
    expect(twice.exceptions["2025-01-06"].movedTo).toBe("2025-01-09");
    const reversed = reschedule(once, "2025-01-07", "2025-01-06", "swap");
    expect(reversed.exceptions["2025-01-06"]).toEqual({
      modality: "Corrida",
      distanceKm: 8,
      durationMinutes: 45,
    });
    expect(reversed.exceptions["2025-01-07"]).toEqual({
      modality: "Descanso",
      distanceKm: null,
      durationMinutes: null,
    });
  });
  it("creates ISO week defaults and detects actual running without distance goals", () => {
    const schedule = defaultSchedule("2025-01-01");
    expect(schedule.week["6"].modality).toBe("Longão");
    const a = {
      ...athlete,
      activities: [
        {
          id: "run",
          name: "Easy",
          type: "trail_running",
          start: "2025-01-06T12:00:00Z",
          distance: 5000,
          duration: 1800,
          averageHR: null,
          maxHR: null,
          averageSpeed: null,
          aerobicEffect: null,
          anaerobicEffect: null,
          load: null,
          zones: [],
          cadence: null,
          verticalOscillation: null,
          groundContactTime: null,
          sets: null,
          reps: null,
          blocks: [],
        },
      ],
    };
    expect(
      attendance(a, schedule, new Date("2025-01-06T12:00:00Z"), 1)[0],
    ).toMatchObject({ status: "realizado", activityIds: ["run"] });
  });
  it("honors exceptions and effective date", () => {
    const schedule = defaultSchedule("2025-01-07");
    schedule.exceptions["2025-01-08"] = {
      modality: "Força",
      distanceKm: null,
      durationMinutes: null,
    };
    expect(getPlan(schedule, "2025-01-06")).toEqual({
      modality: "Descanso",
      distanceKm: null,
      durationMinutes: null,
    });
    expect(getPlan(schedule, "2025-01-08").modality).toBe("Força");
  });
  it("moves immutably and rejects invalid cross-week dates", () => {
    const schedule = defaultSchedule("2025-01-01");
    const moved = reschedule(schedule, "2025-01-06", "2025-01-07", "move");
    expect(moved.exceptions["2025-01-07"].modality).toBe("Corrida");
    expect(moved.exceptions["2025-01-06"].movedTo).toBe("2025-01-07");
    expect(schedule.exceptions).toEqual({});
    expect(() => reschedule(schedule, "2025-01-06", "2025-01-13")).toThrow();
  });
  it("does not count a moved long run as a missed Saturday or erase another move", () => {
    const schedule = defaultSchedule("2025-01-01");
    const sunday = reschedule(schedule, "2025-01-11", "2025-01-12");
    const twice = reschedule(sunday, "2025-01-03", "2025-01-02");
    expect(twice.exceptions["2025-01-11"]).toMatchObject({
      modality: "Descanso",
      movedTo: "2025-01-12",
    });
    expect(twice.exceptions["2025-01-12"]).toMatchObject({
      modality: "Longão",
      movedFrom: "2025-01-11",
    });
    const entry = attendance(
      { ...athlete, coverageStart: "2025-01-01", coverageEnd: "2025-01-31" },
      sunday,
      new Date("2025-01-13T12:00:00Z"),
      3,
    );
    expect(entry.find((x) => x.date === "2025-01-11")?.status).toBe(
      "remanejado",
    );
  });
  it("requires both valid coverage bounds before marking a missed session", () => {
    expect(
      attendance(
        { ...athlete, coverageStart: null },
        defaultSchedule("2025-01-01"),
        new Date("2025-01-08T12:00:00Z"),
        3,
      ).find((x) => x.date === "2025-01-06")?.status,
    ).toBe("sem_dados");
  });
  it("validates WhatsApp E.164 digits and personalizes the default message", () => {
    const profile = {
      whatsapp: "+55 (11) 99999-1234",
      name: "Ana",
    } as AthleteProfile;
    expect(
      whatsappLink(profile)?.startsWith("https://wa.me/5511999991234?text="),
    ).toBe(true);
    expect(whatsappLink({ ...profile, whatsapp: "123" })).toBeNull();
  });
});
