import { describe, expect, it } from "vitest";
import { parseGarminWorkoutEvidence } from "../src/lib/garmin/workout-evidence";
import {
  decodeWorkoutEvidence,
  emptyWorkoutEvidence,
} from "../src/lib/workout-evidence";

const speedStep = (overrides: Record<string, unknown> = {}) => ({
  stepIndex: 0,
  stepType: "INTERVAL",
  targetType: "SPEED",
  targetValue: 0,
  targetValueLow: 3,
  targetValueHigh: 4,
  ...overrides,
});

describe("Garmin workout evidence", () => {
  it("converte o contrato Garmin de SPEED para limites de pace em ordem crescente", () => {
    const { evidence } = parseGarminWorkoutEvidence({ steps: [speedStep()] });
    expect(evidence.targets).toHaveLength(1);
    expect(evidence.targets[0].paceMinSPerKm).toBe(250);
    expect(evidence.targets[0].paceMaxSPerKm).toBeCloseTo(333.33, 2);
  });

  it("não interpreta zonas nem HEART_RATE como pace", () => {
    const { evidence } = parseGarminWorkoutEvidence({
      steps: [
        speedStep({ targetValue: 2 }),
        speedStep({ targetType: "HEART_RATE", targetValue: 0 }),
      ],
    });
    expect(evidence.targets).toEqual([]);
    expect(evidence.warnings).toHaveLength(1);
  });

  it("aceita limites explícitos SEC/KM e descarta faixa invertida, negativa ou sem unidade", () => {
    const { evidence } = parseGarminWorkoutEvidence({
      steps: [
        {
          stepIndex: 0,
          targetType: "PACE",
          targetValueLow: 300,
          targetValueHigh: 330,
          targetUnit: "SEC/KM",
        },
        {
          stepIndex: 1,
          targetType: "PACE",
          targetValueLow: 330,
          targetValueHigh: 300,
          targetUnit: "SEC/KM",
        },
        {
          stepIndex: 2,
          targetType: "PACE",
          targetValueLow: -1,
          targetValueHigh: 300,
          targetUnit: "SEC/KM",
        },
        {
          stepIndex: 3,
          targetType: "PACE",
          targetValueLow: 300,
          targetValueHigh: 330,
          targetUnit: "UNKNOWN",
        },
      ],
    });
    expect(
      evidence.targets.map(({ paceMinSPerKm, paceMaxSPerKm }) => [
        paceMinSPerKm,
        paceMaxSPerKm,
      ]),
    ).toEqual([[300, 330]]);
    expect(evidence.warnings.join(" ")).toContain("unidade explícita");
  });

  it("expande repetição flat por índice de retorno, contando a primeira execução", () => {
    const { evidence } = parseGarminWorkoutEvidence({
      steps: [
        speedStep({ stepIndex: 0 }),
        speedStep({ stepIndex: 1 }),
        {
          stepIndex: 2,
          durationType: "REPEAT_UNTIL_STEPS_CMPLT",
          durationValue: 0,
          targetValue: 3,
        },
      ],
    });
    expect(evidence.targets).toHaveLength(6);
    expect(evidence.targets.map((step) => step.repetition)).toEqual([
      1, 1, 2, 2, 3, 3,
    ]);
  });

  it("limita repetição inválida e percorre repetições aninhadas sem loop", () => {
    const { evidence } = parseGarminWorkoutEvidence({
      steps: [
        { stepIndex: 0, workoutSteps: [speedStep()], numberOfIterations: 2 },
        {
          stepIndex: 1,
          durationType: "REPEAT_UNTIL_STEPS_CMPLT",
          durationValue: 99,
          targetValue: 1000000,
        },
      ],
    });
    expect(evidence.targets).toHaveLength(2);
    expect(evidence.warnings.join(" ")).toContain("repetição inválida");
  });

  it("percorre workoutSegments/workoutSteps e a forma alternativa steps", () => {
    const { evidence } = parseGarminWorkoutEvidence([
      {
        workoutSegments: [{ workoutSteps: [speedStep({ name: "segmento" })] }],
      },
      { steps: [speedStep({ name: "steps" })] },
    ]);
    expect(evidence.targets.map((step) => step.label)).toEqual([
      "segmento",
      "steps",
    ]);
  });

  it("aceita somente laps com índice inteiro válido e não promove agregados nem sets a voltas", () => {
    const { evidence, laps } = parseGarminWorkoutEvidence({
      lapDTOs: [
        { lapIndex: 2, distanceM: 0, elapsedS: 0, movingS: null },
        { lapIndex: -1 },
        { lapIndex: 1.5 },
      ],
      splitSummaries: [{ lapIndex: 4 }],
      summarizedExerciseSets: [{ lapIndex: 5 }],
    });
    expect(laps).toHaveLength(1);
    expect(laps[0]).toMatchObject({
      index: 2,
      distanceM: 0,
      elapsedS: 0,
      movingS: null,
    });
    expect(evidence.lapOrigin).toBe("chronological");

    const aggregate = parseGarminWorkoutEvidence({
      splitSummaries: [{ lapIndex: 1 }],
      summarizedExerciseSets: [{ lapIndex: 2 }],
    });
    expect(aggregate.laps).toEqual([]);
    expect(aggregate.evidence.lapOrigin).toBe("aggregate");
    expect(aggregate.evidence.warnings.join(" ")).toContain(
      "não parciais cronológicas",
    );
  });

  it("preserva zeros válidos, moving null e samples explícitos com offset", () => {
    const { evidence, laps } = parseGarminWorkoutEvidence({
      laps: [
        { index: 0, distance: 0, elapsedDuration: 0, movingDuration: null },
      ],
      samples: [
        { offsetS: 0, speedMetersPerSecond: 2, heartRate: 0 },
        { offsetS: 10, paceSecondsPerKilometer: 321, speedMetersPerSecond: 4 },
      ],
    });
    expect(laps[0]).toMatchObject({
      index: 0,
      distanceM: 0,
      elapsedS: 0,
      movingS: null,
    });
    expect(evidence.samples).toEqual([
      { offsetS: 0, paceSPerKm: 500, heartRate: null },
      { offsetS: 10, paceSPerKm: 321, heartRate: null },
    ]);
  });
});

describe("decodeWorkoutEvidence", () => {
  it("rejeita inputs inválidos e remove campos desconhecidos, inclusive credenciais", () => {
    expect(decodeWorkoutEvidence({ version: 2 })).toBeNull();
    const evidence = emptyWorkoutEvidence();
    const decoded = decodeWorkoutEvidence({
      ...evidence,
      apiKey: "secret",
      password: "secret",
      unknown: true,
    });
    expect(decoded).toEqual(evidence);
    expect(JSON.stringify(decoded)).not.toContain("secret");
  });
});
