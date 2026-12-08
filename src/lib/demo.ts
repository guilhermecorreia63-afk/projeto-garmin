import type { Activity, Athlete, Health } from "./types";
import { dayKey, shiftDay } from "./dates";
export function demoAthletes(now = new Date()): Athlete[] {
  const today = dayKey(now);
  return [
    {
      name: "Marina Costa",
      profile: "Iniciante 5k",
      pace: 7.4,
      distance: 3500,
    },
    {
      name: "Rafael Lima",
      profile: "Intermediario 10k",
      pace: 5.7,
      distance: 7000,
    },
    {
      name: "Beatriz Alves",
      profile: "Avancado Maratona",
      pace: 4.8,
      distance: 12000,
    },
  ].map((person, p) => {
    const activities: Activity[] = [];
    for (let d = 55; d >= 0; d--) {
      if (d % 7 === 1 || d % 7 === 4 || (p === 0 && d % 7 === 6)) continue;
      const distance = Math.round(
        person.distance * (1 + (55 - d) / 300) * (d % 7 === 0 ? 1.5 : 1),
      );
      const duration = Math.round((distance / 1000) * person.pace * 60);
      activities.push({
        id: `demo-${p}-${d}`,
        name: d % 7 === 0 ? "Longo progressivo" : "Rodagem leve",
        type: "running",
        start: `${shiftDay(today, -d)}T10:00:00Z`,
        distance,
        duration,
        averageHR: 142 + (d % 13),
        maxHR: 168,
        averageSpeed: distance / duration,
        aerobicEffect: 2.8,
        anaerobicEffect: 0.4,
        load: 65 + (d % 30),
        zones: [
          duration * 0.1,
          duration * 0.65,
          duration * 0.2,
          duration * 0.05,
          0,
        ],
        cadence: p ? 174 : null,
        verticalOscillation: null,
        groundContactTime: null,
        sets: null,
        reps: null,
        movingTime: duration,
        elapsedTime: duration,
        pauseCount: null,
        pausedTime: 0,
        elevationGain: null,
        averageCadence: p ? 174 : null,
        averagePower: null,
        strideLength: null,
        sourceProvider: "demo",
        blocks: [],
      });
    }
    const health: Health[] = Array.from({ length: 7 }, (_, d) => ({
      date: shiftDay(today, -d),
      rhr: 53 + p * 3 + (p === 0 && d === 0 ? 8 : 0),
      rhr7: 53 + p * 3,
      batteryWake: p === 0 ? 38 : 81,
      batteryNow: p === 0 ? 24 : 65,
      steps: 8000 + p * 1500,
      stress: 26 + p,
      sleepSeconds: p === 0 && d === 0 ? 5.5 * 3600 : 7.6 * 3600,
      deep: 5400,
      light: 14000,
      rem: 6000,
      sleepScore: p === 0 ? 58 : 86,
    }));
    return {
      id: `demo-${p}`,
      name: person.name,
      profile: person.profile,
      demo: true,
      activities,
      health,
      coverageStart: shiftDay(today, -55),
      coverageEnd: today,
    };
  });
}
