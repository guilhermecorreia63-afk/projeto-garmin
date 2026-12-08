import { emptyWorkoutEvidence } from "../workout-evidence";
import type {
  WorkoutEvidence,
  WorkoutLap,
  WorkoutTargetStep,
} from "../workout-analysis-types";
const object = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const finite = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : null;
const positive = (value: unknown) => {
  const n = finite(value);
  return n !== null && n > 0 ? n : null;
};
const text = (value: unknown) =>
  typeof value === "string" ? value.slice(0, 200) : "";
function paceBounds(step: Record<string, unknown>): [number, number] | null {
  const explicitLow = positive(step.paceMinSPerKm),
    explicitHigh = positive(step.paceMaxSPerKm);
  if (explicitLow !== null && explicitHigh !== null)
    return explicitLow <= explicitHigh ? [explicitLow, explicitHigh] : null;
  if (step.targetType === "SPEED" && step.targetValue !== 0) return null;
  const low = positive(step.targetValueLow ?? step.targetValueOne),
    high = positive(step.targetValueHigh ?? step.targetValueTwo);
  if (low === null || high === null) return null;
  if (step.targetType === "SPEED" && step.targetValue === 0)
    return [1000 / Math.max(low, high), 1000 / Math.min(low, high)];
  const unit = text(step.targetUnit ?? step.targetValueUnit).toUpperCase();
  if (["SECONDS_PER_KILOMETER", "SEC/KM", "S/KM"].includes(unit))
    return low <= high ? [low, high] : null;
  if (["METERS_PER_SECOND", "METER_PER_SECOND", "M/S"].includes(unit))
    return [1000 / Math.max(low, high), 1000 / Math.min(low, high)];
  if (["KILOMETERS_PER_HOUR", "KM/H"].includes(unit))
    return [3600 / Math.max(low, high), 3600 / Math.min(low, high)];
  return null;
}
function stepType(value: unknown): WorkoutTargetStep["type"] {
  const raw = object(value);
  const key = text(raw.stepTypeKey || value).toLowerCase();
  return key.includes("warm")
    ? "warmup"
    : key.includes("cool")
      ? "cooldown"
      : key.includes("recover")
        ? "recovery"
        : key === "rest"
          ? "rest"
          : /active|interval|work|run/.test(key)
            ? "work"
            : "other";
}
export function parseGarminWorkoutEvidence(input: unknown): {
  evidence: WorkoutEvidence;
  laps: WorkoutLap[];
} {
  const root = object(input);
  const evidence = emptyWorkoutEvidence();
  const laps: WorkoutLap[] = [];
  const rawLaps = Array.isArray(root.lapDTOs)
    ? root.lapDTOs
    : Array.isArray(root.laps)
      ? root.laps
      : [];
  for (const [index, value] of rawLaps.slice(0, 5000).entries()) {
    const lap = object(value);
    const position = finite(lap.lapIndex ?? lap.index);
    if (position === null || !Number.isInteger(position)) continue;
    const stamp =
      typeof (lap.startTimeGMT ?? lap.startedAt) === "string"
        ? String(lap.startTimeGMT ?? lap.startedAt)
        : null;
    const start =
      stamp &&
      Number.isFinite(
        Date.parse(
          stamp.replace(" ", "T") +
            (/(?:Z|[+-]\d{2}:\d{2})$/.test(stamp) ? "" : "Z"),
        ),
      )
        ? new Date(
            stamp.replace(" ", "T") +
              (/(?:Z|[+-]\d{2}:\d{2})$/.test(stamp) ? "" : "Z"),
          ).toISOString()
        : null;
    laps.push({
      id: String(lap.lapId ?? lap.id ?? `lap-${index}`),
      index: position,
      startedAt: start,
      distanceM: finite(lap.distanceM ?? lap.distance),
      elapsedS: finite(lap.elapsedS ?? lap.elapsedDuration ?? lap.duration),
      movingS: finite(lap.movingS ?? lap.movingDuration),
      pausedS: finite(lap.pausedS ?? lap.pausedDuration),
      averageHR: positive(lap.averageHR),
      maxHR: positive(lap.maxHR),
      cadence: positive(lap.averageCadence ?? lap.averageRunCadence),
      averagePower: positive(lap.averagePower),
      elevationGainM: finite(lap.elevationGainM ?? lap.elevationGain),
    });
  }
  evidence.lapOrigin = laps.length
    ? "chronological"
    : Array.isArray(root.splitSummaries) && root.splitSummaries.length
      ? "aggregate"
      : "unavailable";
  const workouts = Array.isArray(input)
    ? input
    : Array.isArray(root.workouts)
      ? root.workouts
      : [root];
  let unknownUnits = 0,
    visited = 0;
  function expand(values: unknown[]) {
    const expanded: Record<string, unknown>[] = [];
    for (const [i, value] of values.slice(0, 300).entries()) {
      const step = object(value);
      if (step.durationType === "REPEAT_UNTIL_STEPS_CMPLT") {
        const returnIndex = finite(step.durationValue),
          count = finite(step.targetValue);
        const first = expanded.findIndex(
          (item) => item.__sourceIndex === returnIndex,
        );
        if (
          first < 0 ||
          count === null ||
          !Number.isInteger(count) ||
          count < 1 ||
          count > 50
        ) {
          evidence.warnings.push(
            "Instrução de repetição inválida ou acima do limite; não expandida.",
          );
          continue;
        }
        const group = expanded.slice(first);
        for (const item of group) item.__repetition = 1;
        for (
          let repetition = 2;
          repetition <= count && expanded.length < 300;
          repetition++
        )
          for (const item of group) {
            if (expanded.length >= 300) break;
            expanded.push({ ...item, __repetition: repetition });
          }
        continue;
      }
      if (
        typeof step.durationType === "string" &&
        step.durationType.startsWith("REPEAT_")
      ) {
        evidence.warnings.push(
          "Repetição por condição não expandida sem evidência de execução.",
        );
        continue;
      }
      expanded.push({ ...step, __sourceIndex: finite(step.stepIndex) ?? i });
    }
    return expanded;
  }
  function visit(values: unknown[], inheritedRepetition: number | null = null) {
    for (const step of expand(values)) {
      if (++visited > 300) break;
      const nested = Array.isArray(step.workoutSteps)
        ? step.workoutSteps
        : Array.isArray(step.steps)
          ? step.steps
          : [];
      if (nested.length) {
        const count = finite(step.numberOfIterations ?? step.repeatCount);
        const times =
          count !== null && Number.isInteger(count) && count >= 1
            ? Math.min(count, 50)
            : 1;
        for (let repeat = 1; repeat <= times && visited < 300; repeat++)
          visit(nested, times > 1 ? repeat : inheritedRepetition);
        continue;
      }
      const bounds = paceBounds(step);
      const targetType = text(
        object(step.targetType).workoutTargetTypeKey || step.targetType,
      );
      if (!bounds) {
        if (/pace|speed/i.test(targetType)) unknownUnits++;
        continue;
      }
      const lap = finite(step.lapIndex);
      const start = finite(step.startOffsetS ?? step.startOffsetSeconds),
        end = finite(step.endOffsetS ?? step.endOffsetSeconds);
      const numericIndex = finite(step.stepIndex ?? step.stepOrder);
      evidence.targets.push({
        id: `garmin-step-${evidence.targets.length + 1}`,
        label:
          text(step.name ?? step.description) ||
          `Passo ${numericIndex ?? evidence.targets.length + 1}`,
        type: stepType(step.intensity ?? step.stepType),
        lapIndex: lap !== null && Number.isInteger(lap) ? lap : null,
        startOffsetS: start,
        endOffsetS: end,
        paceMinSPerKm: bounds[0],
        paceMaxSPerKm: bounds[1],
        repetition: finite(step.__repetition) ?? inheritedRepetition,
      source: "Garmin · workout associado",
      originalStepIndex:numericIndex!==null&&Number.isInteger(numericIndex)?numericIndex:null,
      });
    }
  }
  for (const item of workouts) {
    const workout = object(item);
    if (Array.isArray(workout.workoutSegments)) {
      for (const segment of workout.workoutSegments) {
        const s = object(segment);
        visit(Array.isArray(s.workoutSteps) ? s.workoutSteps : []);
      }
    } else
      visit(
        Array.isArray(workout.steps)
          ? workout.steps
          : Array.isArray(workout.workoutSteps)
            ? workout.workoutSteps
            : [],
      );
  }
  if (evidence.targets.length)
    evidence.targetOrigin = "Garmin · workout associado à atividade";
  if (unknownUnits)
    evidence.warnings.push(
      `${unknownUnits} passo(s) com alvo por zona ou sem limites/unidade explícita válidos; faixa não inferida por segurança.`,
    );
  if (visited > 300)
    evidence.warnings.push(
      "Passos/repetições excederam o limite de leitura segura.",
    );
  if (evidence.lapOrigin === "aggregate")
    evidence.warnings.push(
      "splitSummaries são resumos agregados, não parciais cronológicas.",
    );
  const samples = Array.isArray(root.samples) ? root.samples : [];
  for (const value of samples.slice(0, 20000)) {
    const sample = object(value);
    const offset = finite(sample.offsetS ?? sample.offsetSeconds);
    if (offset === null) continue;
    const explicitPace = positive(
        sample.paceSecondsPerKilometer ?? sample.paceSPerKm,
      ),
      speed = positive(sample.speedMetersPerSecond);
    evidence.samples.push({
      offsetS: offset,
      paceSPerKm: explicitPace ?? (speed === null ? null : 1000 / speed),
      heartRate: positive(sample.heartRate),
    });
  }
  return { evidence, laps };
}
