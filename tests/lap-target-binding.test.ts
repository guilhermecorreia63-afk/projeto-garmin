import { describe, expect, it } from "vitest";
import { bindRecordedTargets } from "../src/lib/garmin/lap-target-binding";
import type {
  WorkoutLap,
  WorkoutTargetStep,
} from "../src/lib/workout-analysis-types";
const target = (step: number, rep = 1): WorkoutTargetStep => ({
  id: `step-${step}-${rep}`,
  label: "Tiro",
  type: "work",
  lapIndex: null,
  startOffsetS: null,
  endOffsetS: null,
  paceMinSPerKm: 300,
  paceMaxSPerKm: 330,
  repetition: rep,
  originalStepIndex: step,
  source: "Garmin",
});
const lap = (
  index: number,
  step: number,
  offset: number,
  distance = 500,
): WorkoutLap => ({
  id: `lap-${index}`,
  index,
  workoutStepIndex: step,
  startedAt: new Date(
    Date.parse("2026-12-01T10:00:00Z") + offset * 1000,
  ).toISOString(),
  distanceM: distance,
  elapsedS: 150,
  movingS: 150,
  pausedS: 0,
  averageHR: 150,
  maxHR: 170,
  cadence: null,
  averagePower: null,
  elevationGainM: null,
});
describe("passos efetivamente gravados e laps registrados", () => {
  it("associa repetições pelo índice gravado e preserva recuperações sem alvo entre tiros", () => {
    const result = bindRecordedTargets(
      [target(2, 1), target(2, 2)],
      [lap(1, 2, 0), lap(2, 3, 150), lap(3, 2, 300)],
      "2026-12-01T10:00:00Z",
    );
    expect(result.targets.map((t) => t.lapIndices)).toEqual([[1], [3]]);
    expect(result.targets[1]).toMatchObject({
      startOffsetS: 300,
      endOffsetS: 450,
    });
  });
  it("agrupa auto-laps do mesmo passo sem atribuir tiro ao descanso", () => {
    const result = bindRecordedTargets(
      [target(0), target(2, 1), target(2, 2)],
      [
        lap(1, 0, 0, 1000),
        lap(2, 0, 150, 1000),
        lap(3, 2, 300, 1000),
        lap(4, 2, 450, 30),
        lap(5, 3, 600),
        lap(6, 2, 750, 1000),
        lap(7, 2, 900, 40),
      ],
      "2026-12-01T10:00:00Z",
    );
    expect(result.targets.map((t) => t.lapIndices)).toEqual([
      [1, 2],
      [3, 4],
      [6, 7],
    ]);
    expect(result.targets[0].lapIndex).toBeNull();
  });
  it("não inventa correspondência se o número de execuções divergir", () => {
    const result = bindRecordedTargets(
      [target(2, 1), target(2, 2), target(2, 3)],
      [lap(1, 2, 0), lap(2, 3, 150), lap(3, 2, 300)],
      "2026-12-01T10:00:00Z",
    );
    expect(result.targets.every((t) => t.lapIndices === undefined)).toBe(true);
    expect(result.warnings).toHaveLength(1);
  });
  it("permite laps adjacentes repetidos sem recuperação quando cada lap fecha uma execução", () => {
    const result = bindRecordedTargets(
      [target(2, 1), target(2, 2)],
      [lap(1, 2, 0), lap(2, 2, 150)],
      "2026-12-01T10:00:00Z",
    );
    expect(result.targets.map((t) => t.lapIndices)).toEqual([[1], [2]]);
  });
});
