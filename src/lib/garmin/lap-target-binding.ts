import type { WorkoutLap, WorkoutTargetStep } from "../workout-analysis-types";
export function bindRecordedTargets(
  targets: WorkoutTargetStep[],
  laps: WorkoutLap[],
  activityStart: string,
): { targets: WorkoutTargetStep[]; warnings: string[] } {
  const ordered = [...laps].sort(
    (a, b) =>
      (Date.parse(a.startedAt ?? "") || 0) -
        (Date.parse(b.startedAt ?? "") || 0) || a.index - b.index,
  );
  const groups: { step: number; laps: WorkoutLap[] }[] = [];
  for (const lap of ordered) {
    const step = lap.workoutStepIndex;
    if (
      step === null ||
      step === undefined ||
      !Number.isInteger(step) ||
      step < 0
    ) {
      if (groups.length && groups[groups.length - 1].step !== -1)
        groups.push({ step: -1, laps: [] });
      continue;
    }
    const previous = groups[groups.length - 1];
    if (previous?.step === step) previous.laps.push(lap);
    else groups.push({ step, laps: [lap] });
  }
  const warnings: string[] = [];
  const result = targets.map((target) => ({ ...target }));
  const steps = [
    ...new Set(
      result
        .map((t) => t.originalStepIndex)
        .filter((v): v is number => v !== null && v !== undefined),
    ),
  ];
  const start = Date.parse(activityStart);
  for (const step of steps) {
    const expected = result.filter((t) => t.originalStepIndex === step);
    let candidates = groups
      .filter((group) => group.step === step)
      .map((group) => group.laps);
    if (candidates.length !== expected.length) {
      const single = ordered.filter((lap) => lap.workoutStepIndex === step);
      if (single.length === expected.length)
        candidates = single.map((lap) => [lap]);
      else {
        warnings.push(
          `Passo ${step + 1}: ${expected.length} execução(ões) prevista(s) e ${candidates.length} grupo(s) de laps registrados; associação ambígua preservada sem valor real.`,
        );
        continue;
      }
    }
    for (let n = 0; n < expected.length; n++) {
      const target = expected[n],
        actual = candidates[n];
      const indices = actual.map((lap) => lap.index);
      if (new Set(indices).size !== indices.length) continue;
      target.lapIndices = indices;
      target.lapIndex = indices.length === 1 ? indices[0] : null;
      const first = Date.parse(actual[0].startedAt ?? ""),
        last = actual.at(-1)!;
      const lastStart = Date.parse(last.startedAt ?? "");
      if (
        Number.isFinite(start) &&
        Number.isFinite(first) &&
        Number.isFinite(lastStart) &&
        last.elapsedS !== null &&
        last.elapsedS >= 0 &&
        first >= start
      ) {
        target.startOffsetS = (first - start) / 1000;
        target.endOffsetS = (lastStart - start) / 1000 + last.elapsedS;
      }
      target.source = "Garmin · passo gravado no relógio e laps registrados";
    }
  }
  if (!steps.length && targets.length)
    warnings.push(
      "Os alvos não possuem índice de passo para associação exata aos laps.",
    );
  return { targets: result, warnings };
}
