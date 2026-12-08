import { describe, expect, it } from "vitest";
import {
  analyzeWorkout,
  checkLapPace,
  formatLapPace,
} from "../src/lib/automatic-workout-analysis";
import type {
  WorkoutAnalysisInput,
  WorkoutLap,
  WorkoutTargetStep,
} from "../src/lib/workout-analysis-types";

const lap = (overrides: Partial<WorkoutLap> = {}): WorkoutLap => ({
  id: "a",
  index: 1,
  startedAt: null,
  distanceM: 1000,
  elapsedS: 300,
  movingS: 290,
  pausedS: null,
  averageHR: 150,
  maxHR: null,
  cadence: null,
  averagePower: null,
  elevationGainM: null,
  ...overrides,
});
const step = (
  overrides: Partial<WorkoutTargetStep> = {},
): WorkoutTargetStep => ({
  id: "t",
  label: "work",
  type: "work",
  lapIndex: null,
  startOffsetS: null,
  endOffsetS: null,
  paceMinSPerKm: 280,
  paceMaxSPerKm: 310,
  repetition: null,
  source: "test",
  ...overrides,
});
const input = (
  overrides: Partial<WorkoutAnalysisInput> = {},
): WorkoutAnalysisInput => ({
  id: "w",
  name: "run",
  sport: "run",
  startedAt: "",
  distanceM: 2000,
  elapsedS: 600,
  movingS: 580,
  pauseCount: null,
  pausedS: null,
  elevationGainM: null,
  averageHR: null,
  maxHR: null,
  cadence: null,
  averagePower: null,
  strideLength: null,
  provider: null,
  laps: [lap(), lap({ id: "b", index: 2, movingS: 300 })],
  evidence: {
    version: 1,
    lapOrigin: "chronological",
    targetOrigin: "device",
    targets: [],
    samples: [],
    warnings: [],
  },
  ...overrides,
});

describe("automatic workout analysis", () => {
  it("combina auto-laps registrados no mesmo passo e calcula o real pela soma de tempo e distância", () => {
    const target = step({
      lapIndex: null,
      lapIndices: [1, 2],
      paceMinSPerKm: 300,
      paceMaxSPerKm: 330,
    });
    const result = analyzeWorkout(
      input({
        laps: [
          lap({ movingS: 300, elapsedS: 310, averageHR: 150 }),
          lap({
            id: "b",
            index: 2,
            movingS: 310,
            elapsedS: 310,
            averageHR: 160,
          }),
        ],
        evidence: { ...input().evidence, targets: [target] },
      }),
    );
    expect(result.targets[0]).toMatchObject({
      lapIds: ["a", "b"],
      paceSPerKm: 305,
      distanceM: 2000,
      durationS: 620,
      averageHR: 155,
      status: "within",
    });
    expect(result.timeline.every((point) => point.targetRange !== null)).toBe(
      true,
    );
  });
  it("usa início da atividade como âncora e não associa alvos duplicados", () => {
    const l = lap({
      startedAt: "2026-01-01T00:02:00Z",
      elapsedS: 60,
      movingS: 60,
    });
    const targets = [
      step({ id: "outside", startOffsetS: 0, endOffsetS: 60 }),
      step({ id: "real", startOffsetS: 120, endOffsetS: 180 }),
    ];
    const result = analyzeWorkout(
      input({
        startedAt: "2026-01-01T00:00:00Z",
        laps: [l],
        evidence: { ...input().evidence, targets },
      }),
    );
    expect(result.timeline[0].offsetS).toBe(120);
    expect(result.targets[0].status).toBe("unmatched");
    expect(result.targets[1].matchBasis).toBe("time");
    const duplicate = analyzeWorkout(
      input({
        laps: [l],
        evidence: {
          ...input().evidence,
          targets: [
            step({ id: "a", lapIndex: 1 }),
            step({ id: "b", lapIndex: 1 }),
          ],
        },
      }),
    );
    expect(duplicate.targets.every((t) => t.status === "unmatched")).toBe(true);
  });
  it("calcula pace por moving e limites inclusivos, sem pace infinito", () => {
    expect(checkLapPace(lap({ movingS: 300 }), 300, 300)).toEqual({
      paceSPerKm: 300,
      status: "within",
    });
    expect(
      checkLapPace(lap({ movingS: 0, elapsedS: 320 }), 300, 310).status,
    ).toBe("above");
    expect(checkLapPace(lap({ distanceM: 0 }), 300, 310)).toEqual({
      paceSPerKm: null,
      status: "missing",
    });
    expect(() => checkLapPace(lap(), 0, 10)).toThrow(RangeError);
    expect(formatLapPace(299.8)).toBe("5:00");
  });

  it("ordena sem mutar, define aquecimento, clamps e inclui aquecimento vazio/completo", () => {
    const laps = [lap({ id: "2", index: 2 }), lap({ id: "1", index: 1 })];
    expect(
      analyzeWorkout(input({ laps })).warmup.laps.map((l) => l.id),
    ).toEqual(["1"]);
    expect(laps[0].id).toBe("2");
    expect(analyzeWorkout(input({ laps }), -3).warmupLapCount).toBe(0);
    expect(analyzeWorkout(input({ laps }), 99).warmup.laps).toHaveLength(2);
    expect(analyzeWorkout(input({ laps: [lap()] })).warmupLapCount).toBe(0);
    expect(
      analyzeWorkout(input({ laps: [lap()] }), 1).warmup.laps,
    ).toHaveLength(1);
    expect(analyzeWorkout(input({ laps }), 0).remainder.laps).toHaveLength(2);
  });

  it("não classifica voltas aggregate/unavailable nem fabrica seções", () => {
    for (const lapOrigin of ["aggregate", "unavailable"] as const) {
      const result = analyzeWorkout(
        input({ evidence: { ...input().evidence, lapOrigin } }),
      );
      expect(result.warmup.laps).toEqual([]);
      expect(result.targets).toEqual([]);
      expect(result.warnings.join(" ")).toContain(lapOrigin);
    }
  });

  it("rotula zero, missing e short; agrega com cobertura e peso de duração", () => {
    const result = analyzeWorkout(
      input({
        laps: [
          lap({ distanceM: 0, elapsedS: 0, movingS: 0 }),
          lap({
            id: "s",
            index: 2,
            distanceM: 50,
            elapsedS: 15,
            movingS: 15,
            averageHR: null,
          }),
          lap({
            id: "m",
            index: 3,
            distanceM: null,
            elapsedS: null,
            movingS: null,
          }),
        ],
      }),
      0,
    );
    expect(result.remainder.laps.map((l) => l.labels)).toEqual([
      ["zero"],
      ["short"],
      ["missing"],
    ]);
    expect(result.remainder.heartRateCoverage).toBe(0);
    expect(result.remainder.durationS).toBe(15);
  });

  it("mapeia targets somente por lap binding ou janela integral e mantém repetições", () => {
    const targets = [
      step({ id: "bound", lapIndex: 2 }),
      step({ id: "window", startOffsetS: 0, endOffsetS: 300 }),
      step({ id: "partial", startOffsetS: 1000, endOffsetS: 1010 }),
      step({ id: "repeat", lapIndex: 3, repetition: 2 }),
      step({ id: "none" }),
    ];
    const result = analyzeWorkout(
      input({
        laps: [...input().laps, lap({ id: "c", index: 3 })],
        evidence: { ...input().evidence, targets },
      }),
    );
    expect(result.targets.map((t) => t.lapId)).toEqual([
      "b",
      "a",
      null,
      "c",
      null,
    ]);
    expect(result.targets[1].matchBasis).toBe("time");
    expect(result.targets[4].status).toBe("unmatched");
  });

  it("timeline usa samples únicos e omite ranges em sobreposição; fallback marca médias de volta", () => {
    const targets = [
      step({ id: "x", startOffsetS: 0, endOffsetS: 300 }),
      step({ id: "y", startOffsetS: 200, endOffsetS: 400 }),
    ];
    const sampled = analyzeWorkout(
      input({
        evidence: {
          ...input().evidence,
          targets,
          samples: [
            { offsetS: 250, paceSPerKm: 300, heartRate: 140 },
            { offsetS: 250, paceSPerKm: 301, heartRate: 141 },
            { offsetS: 20, paceSPerKm: 0, heartRate: null },
          ],
        },
      }),
    );
    expect(sampled.timelineBasis).toBe("samples");
    expect(sampled.timeline.map((p) => p.offsetS)).toEqual([20, 250]);
    expect(sampled.timeline[0].targetRange).toBeNull();
    expect(sampled.timeline[1].targetRange).toBeNull();
    const averages = analyzeWorkout(input());
    expect(averages.timelineBasis).toBe("lap-averages");
    expect(averages.timeline).toHaveLength(4);
    expect(averages.warnings.join(" ")).toContain(
      "não representam amostragem instantânea",
    );
  });

  it("preserva targets unmatched e timeline de samples sem voltas cronológicas", () => {
    const evidence = {
      ...input().evidence,
      lapOrigin: "aggregate" as const,
      targets: [
        step({ id: "ref", lapIndex: null, startOffsetS: 0, endOffsetS: 30 }),
      ],
      samples: [{ offsetS: 10, paceSPerKm: 300, heartRate: null }],
    };
    const result = analyzeWorkout(input({ evidence }));
    expect(result.targets).toHaveLength(1);
    expect(result.targets[0]).toMatchObject({
      lapId: null,
      status: "unmatched",
    });
    expect(result.timelineBasis).toBe("samples");
    expect(result.timeline[0].targetRange).toEqual([280, 310]);
    expect(result.warmup.laps).toEqual([]);
  });

  it("associa somente lap integral dentro do step e rejeita índice duplicado", () => {
    const laps = [
      lap({ id: "first", index: 1, elapsedS: 300 }),
      lap({ id: "second", index: 2, elapsedS: 300 }),
    ];
    const targets = [
      step({ id: "single", startOffsetS: 300, endOffsetS: 600 }),
      step({ id: "tiny", startOffsetS: 100, endOffsetS: 110 }),
      step({ id: "ambiguous", lapIndex: 1 }),
    ];
    const duplicateIndex = lap({ id: "duplicate", index: 1 });
    const result = analyzeWorkout(
      input({ laps, evidence: { ...input().evidence, targets } }),
    );
    expect(result.targets[0].lapId).toBe("second");
    expect(result.targets[1].status).toBe("unmatched");
    const ambiguous = analyzeWorkout(
      input({
        laps: [...laps, duplicateIndex],
        evidence: {
          ...input().evidence,
          targets: [step({ id: "ambiguous", lapIndex: 1 })],
        },
      }),
    );
    expect(ambiguous.targets[0].status).toBe("unmatched");
  });

  it("agrega pace por duração moving efetiva e não exige elapsed para pace", () => {
    const result = analyzeWorkout(
      input({
        laps: [
          lap({ distanceM: 1000, elapsedS: 400, movingS: 300 }),
          lap({
            id: "b",
            index: 2,
            distanceM: 1000,
            elapsedS: null,
            movingS: 300,
          }),
        ],
      }),
      0,
    );
    expect(result.remainder.paceSPerKm).toBe(300);
    expect(result.remainder.durationS).toBe(400);
    expect(result.timelineBasis).toBe("unavailable");
    expect(result.warnings.join(" ")).toContain("elapsed desconhecido");
  });

  it("usa offsets startedAt para preservar gaps e alvos são half-open em boundaries", () => {
    const laps = [
      lap({
        id: "a",
        index: 1,
        startedAt: "2026-01-01T00:00:00Z",
        elapsedS: 60,
      }),
      lap({
        id: "b",
        index: 2,
        startedAt: "2026-01-01T00:02:00Z",
        elapsedS: 60,
      }),
    ];
    const targets = [
      step({ id: "left", startOffsetS: 0, endOffsetS: 60 }),
      step({ id: "right", startOffsetS: 60, endOffsetS: 120 }),
    ];
    const result = analyzeWorkout(
      input({
        laps,
        evidence: {
          ...input().evidence,
          targets,
          samples: [
            { offsetS: 59.9, paceSPerKm: 300, heartRate: null },
            { offsetS: 60, paceSPerKm: 301, heartRate: null },
            { offsetS: 90, paceSPerKm: 302, heartRate: null },
          ],
        },
      }),
      0,
    );
    expect(result.timeline.map((p) => p.targetRange)).toEqual([
      [280, 310],
      [280, 310],
      [280, 310],
    ]);
    const gap = analyzeWorkout(input({ laps }), 0);
    expect(gap.timeline.map((p) => p.offsetS)).toEqual([0, 60, 90, 120, 180]);
    expect(gap.timeline[2]).toMatchObject({
      paceSPerKm: null,
      targetRange: null,
    });
    expect(gap.warnings.join(" ")).not.toContain("Offsets de volta acumulados");
  });

  it("rejeita NaN/Infinity nos limites e normaliza aquecimento não finito", () => {
    expect(() => checkLapPace(lap(), Number.NaN, 300)).toThrow(RangeError);
    expect(() => checkLapPace(lap(), 300, Number.POSITIVE_INFINITY)).toThrow(
      RangeError,
    );
    expect(analyzeWorkout(input(), Number.NaN).warmupLapCount).toBe(0);
    expect(
      analyzeWorkout(input(), Number.POSITIVE_INFINITY).warmupLapCount,
    ).toBe(0);
  });
});
