import type {
  AnalysisTimelinePoint,
  AutomaticWorkoutAnalysis,
  LapReading,
  LapSection,
  WorkoutAnalysisInput,
  WorkoutLap,
} from "./workout-analysis-types";

type Pace = {
  value: number | null;
  timeBasis: "moving" | "elapsed" | null;
  duration: number | null;
};

export function checkLapPace(
  lap: WorkoutLap,
  paceMinSPerKm: number,
  paceMaxSPerKm: number,
): {
  paceSPerKm: number | null;
  status: "below" | "within" | "above" | "missing";
} {
  if (
    !Number.isFinite(paceMinSPerKm) ||
    paceMinSPerKm <= 0 ||
    !Number.isFinite(paceMaxSPerKm) ||
    paceMaxSPerKm <= 0 ||
    paceMinSPerKm > paceMaxSPerKm
  )
    throw new RangeError(
      "Os limites de pace devem ser positivos, finitos e mínimo <= máximo",
    );
  const moving = Number.isFinite(lap.movingS) && lap.movingS! > 0;
  const time = moving ? lap.movingS : lap.elapsedS;
  const valid =
    Number.isFinite(lap.distanceM) &&
    lap.distanceM! > 0 &&
    Number.isFinite(time) &&
    time! > 0;
  const paceSPerKm = valid ? (time! * 1000) / lap.distanceM! : null;
  return {
    paceSPerKm,
    status:
      paceSPerKm === null
        ? "missing"
        : paceSPerKm < paceMinSPerKm
          ? "below"
          : paceSPerKm > paceMaxSPerKm
            ? "above"
            : "within",
  };
}

export function formatLapPace(secondsPerKm: number | null): string {
  if (
    secondsPerKm === null ||
    !Number.isFinite(secondsPerKm) ||
    secondsPerKm < 0
  )
    return "—";
  const rounded = Math.round(secondsPerKm);
  return `${Math.floor(rounded / 60)}:${String(rounded % 60).padStart(2, "0")}`;
}

function lapPace(lap: WorkoutLap): Pace {
  const moving = Number.isFinite(lap.movingS) && lap.movingS! > 0;
  const time = moving ? lap.movingS : lap.elapsedS;
  const valid =
    Number.isFinite(lap.distanceM) &&
    lap.distanceM! > 0 &&
    Number.isFinite(time) &&
    time! > 0;
  return {
    value: valid ? (time! * 1000) / lap.distanceM! : null,
    timeBasis: valid ? (moving ? "moving" : "elapsed") : null,
    duration: valid ? time! : null,
  };
}

function section(laps: LapReading[]): LapSection {
  const distances = laps.filter((l) => Number.isFinite(l.distanceM));
  const durations = laps.filter(
    (l) => Number.isFinite(l.elapsedS) && l.elapsedS! >= 0,
  );
  const paceLaps = laps.filter(
    (l) =>
      l.paceSPerKm !== null &&
      Number.isFinite(l.paceSPerKm) &&
      l.distanceM !== null &&
      l.distanceM > 0 &&
      ((Number.isFinite(l.movingS) && l.movingS! > 0) ||
        (Number.isFinite(l.elapsedS) && l.elapsedS! > 0)),
  );
  const hrLaps = laps.filter(
    (l) =>
      Number.isFinite(l.averageHR) &&
      l.averageHR! > 0 &&
      Number.isFinite(l.elapsedS) &&
      l.elapsedS! > 0,
  );
  const hrDuration = hrLaps.reduce((n, l) => n + l.elapsedS!, 0);
  const knownDuration = durations.reduce((n, l) => n + l.elapsedS!, 0);
  const paceDistance = paceLaps.reduce((n, l) => n + l.distanceM!, 0);
  const paceTime = paceLaps.reduce(
    (n, l) =>
      n +
      (Number.isFinite(l.movingS) && l.movingS! > 0 ? l.movingS! : l.elapsedS!),
    0,
  );
  return {
    laps,
    distanceM: distances.length
      ? distances.reduce((n, l) => n + l.distanceM!, 0)
      : null,
    durationS: durations.length ? knownDuration : null,
    paceSPerKm:
      paceDistance > 0 && paceTime > 0
        ? (paceTime * 1000) / paceDistance
        : null,
    averageHR: hrDuration
      ? hrLaps.reduce((n, l) => n + l.averageHR! * l.elapsedS!, 0) / hrDuration
      : null,
    heartRateCoverage:
      knownDuration > 0 ? Math.min(1, hrDuration / knownDuration) : 0,
  };
}

function compare(
  step: WorkoutAnalysisInput["evidence"]["targets"][number],
  lap: LapReading | undefined,
  matchBasis: "lap" | "time" | null,
) {
  const p = lap?.paceSPerKm ?? null;
  return {
    step,
    lapId: lap?.id ?? null,
    paceSPerKm: p,
    status:
      !lap || p === null
        ? ("unmatched" as const)
        : p < step.paceMinSPerKm
          ? ("below" as const)
          : p > step.paceMaxSPerKm
            ? ("above" as const)
            : ("within" as const),
    matchBasis: lap && p !== null ? matchBasis : null,
  };
}

function compareRegisteredGroup(
  step: WorkoutAnalysisInput["evidence"]["targets"][number],
  laps: LapReading[],
) {
  if (!laps.length || laps.some((lap) => lap.paceSPerKm === null))
    return compare(step, undefined, null);
  const summary = section(laps);
  const p = summary.paceSPerKm;
  return {
    step,
    lapId: laps[0].id,
    lapIds: laps.map((l) => l.id),
    paceSPerKm: p,
    status:
      p === null
        ? ("unmatched" as const)
        : p < step.paceMinSPerKm
          ? ("below" as const)
          : p > step.paceMaxSPerKm
            ? ("above" as const)
            : ("within" as const),
    matchBasis: "lap" as const,
    distanceM: summary.distanceM,
    durationS: summary.durationS,
    averageHR: summary.averageHR,
  };
}

export function analyzeWorkout(
  input: WorkoutAnalysisInput,
  warmupLapCount?: number,
): AutomaticWorkoutAnalysis {
  const warnings = [...input.evidence.warnings];
  const targets = input.evidence.targets;
  const ordered = [...input.laps].sort(
    (a, b) =>
      a.index - b.index ||
      (a.startedAt ?? "").localeCompare(b.startedAt ?? "") ||
      a.id.localeCompare(b.id),
  );
  const chrono = input.evidence.lapOrigin === "chronological";
  if (!chrono)
    warnings.push(
      `Voltas ${input.evidence.lapOrigin}: não há base para classificação cronológica ou inferência de aquecimento.`,
    );
  const requestedCount =
    warmupLapCount === undefined
      ? ordered.length > 1
        ? 1
        : 0
      : Number.isFinite(warmupLapCount)
        ? Math.floor(warmupLapCount)
        : 0;
  const count = chrono
    ? Math.min(ordered.length, Math.max(0, requestedCount))
    : 0;
  const readings: LapReading[] = chrono
    ? ordered.map((lap) => {
        const p = lapPace(lap);
        const labels: LapReading["labels"] = [];
        const zero =
          lap.distanceM === 0 || (lap.movingS === 0 && lap.elapsedS === 0);
        if (zero) labels.push("zero");
        else {
          if (
            (Number.isFinite(lap.distanceM) &&
              lap.distanceM! > 0 &&
              lap.distanceM! < 100) ||
            (Number.isFinite(lap.elapsedS) &&
              lap.elapsedS! > 0 &&
              lap.elapsedS! < 20)
          )
            labels.push("short");
          if (p.value === null) labels.push("missing");
        }
        return { ...lap, paceSPerKm: p.value, timeBasis: p.timeBasis, labels };
      })
    : [];

  const comparable = readings.filter(
    (l) => l.paceSPerKm !== null && l.distanceM !== null && l.distanceM >= 100,
  );
  if (comparable.length >= 3) {
    const values = comparable.map((l) => l.paceSPerKm!).sort((a, b) => a - b);
    const median =
      values.length % 2
        ? values[(values.length - 1) / 2]
        : (values[values.length / 2 - 1] + values[values.length / 2]) / 2;
    for (const lap of comparable)
      if (lap.paceSPerKm! >= median * 1.3) lap.labels.push("possible-recovery");
  }

  const indices = new Map<number, LapReading[]>();
  for (const lap of readings)
    indices.set(lap.index, [...(indices.get(lap.index) ?? []), lap]);
  const elapsedValid =
    readings.length > 0 &&
    readings.every((l) => Number.isFinite(l.elapsedS) && l.elapsedS! >= 0);
  const allAnchored =
    readings.length > 0 &&
    readings.every((l) => Number.isFinite(Date.parse(l.startedAt ?? "")));
  const activityStart = Date.parse(input.startedAt);
  const baseTime = allAnchored
    ? Number.isFinite(activityStart)
      ? activityStart
      : Date.parse(readings[0].startedAt!)
    : 0;
  let cursor = 0;
  const windows = new Map<LapReading, [number, number]>();
  for (const lap of readings) {
    let start: number;
    if (allAnchored) start = (Date.parse(lap.startedAt!) - baseTime) / 1000;
    else start = cursor;
    if (
      Number.isFinite(start) &&
      Number.isFinite(lap.elapsedS) &&
      lap.elapsedS! >= 0
    ) {
      windows.set(lap, [start, start + lap.elapsedS!]);
      if (!allAnchored) cursor = start + lap.elapsedS!;
    } else if (!allAnchored) cursor = NaN;
  }
  if (readings.length && !allAnchored && !elapsedValid)
    warnings.push(
      "Há elapsed desconhecido; offsets dessas voltas não foram inventados e timeline estimada pode ser incompleta.",
    );
  if (readings.length && !allAnchored && elapsedValid)
    warnings.push(
      "Offsets de volta acumulados por elapsed; gaps reais entre voltas não são conhecidos.",
    );

  const comparisons = targets.map((step) => {
    if (!chrono) return compare(step, undefined, null);
    if (step.lapIndices?.length) {
      const unique = [...new Set(step.lapIndices)];
      const matches = unique.flatMap((index) => indices.get(index) ?? []);
      if (
        matches.length !== unique.length ||
        unique.some((index) =>
          targets.some(
            (other) =>
              other !== step &&
              (other.lapIndices?.includes(index) || other.lapIndex === index),
          ),
        )
      )
        return compare(step, undefined, null);
      return compareRegisteredGroup(step, matches);
    }
    if (step.lapIndex !== null) {
      const matches = indices.get(step.lapIndex) ?? [];
      const unique =
        matches.length === 1 &&
        targets.filter((target) => target.lapIndex === step.lapIndex).length ===
          1;
      return compare(
        step,
        unique ? matches[0] : undefined,
        unique ? "lap" : null,
      );
    }
    if (
      step.startOffsetS === null ||
      step.endOffsetS === null ||
      !Number.isFinite(step.startOffsetS) ||
      !Number.isFinite(step.endOffsetS) ||
      step.endOffsetS <= step.startOffsetS
    )
      return compare(step, undefined, null);
    const overlap = targets.some(
      (other) =>
        other !== step &&
        other.startOffsetS !== null &&
        other.endOffsetS !== null &&
        other.startOffsetS < step.endOffsetS! &&
        step.startOffsetS! < other.endOffsetS,
    );
    if (overlap) return compare(step, undefined, null);
    const matches = readings.filter((l) => {
      const window = windows.get(l);
      return (
        window &&
        step.startOffsetS! <= window[0] &&
        window[1] <= step.endOffsetS!
      );
    });
    return compare(
      step,
      matches.length === 1 ? matches[0] : undefined,
      matches.length === 1 ? "time" : null,
    );
  });

  const samples = input.evidence.samples;
  let timeline: AnalysisTimelinePoint[] = [];
  let timelineBasis: AutomaticWorkoutAnalysis["timelineBasis"] = "unavailable";
  if (samples.length) {
    timelineBasis = "samples";
    const unique = new Map<number, (typeof samples)[number]>();
    for (const sample of [...samples].sort((a, b) => a.offsetS - b.offsetS))
      if (Number.isFinite(sample.offsetS) && !unique.has(sample.offsetS))
        unique.set(sample.offsetS, sample);
    const validTargets = targets.filter(
      (t) =>
        t.startOffsetS !== null &&
        t.endOffsetS !== null &&
        Number.isFinite(t.startOffsetS) &&
        Number.isFinite(t.endOffsetS) &&
        t.endOffsetS! > t.startOffsetS!,
    );
    const conflicts = new Set<string>();
    for (let i = 0; i < validTargets.length; i++)
      for (let j = i + 1; j < validTargets.length; j++) {
        const a = validTargets[i],
          b = validTargets[j];
        if (
          a.startOffsetS! < b.endOffsetS! &&
          b.startOffsetS! < a.endOffsetS!
        ) {
          conflicts.add(a.id);
          conflicts.add(b.id);
        }
      }
    if (conflicts.size)
      warnings.push(
        "Intervalos de alvo sobrepostos parcialmente ou totalmente; ranges dos alvos conflitantes foram omitidos da timeline.",
      );
    timeline = [...unique.values()].map((s) => {
      const active = validTargets.filter(
        (t) =>
          s.offsetS >= t.startOffsetS! &&
          (s.offsetS < t.endOffsetS! ||
            (s.offsetS === t.endOffsetS &&
              !validTargets.some((n) => n.startOffsetS === s.offsetS))) &&
          !conflicts.has(t.id),
      );
      const pace =
        Number.isFinite(s.paceSPerKm) && s.paceSPerKm! > 0
          ? s.paceSPerKm
          : null;
      return {
        offsetS: s.offsetS,
        paceSPerKm: pace,
        heartRate: s.heartRate,
        targetRange:
          active.length === 1
            ? [active[0].paceMinSPerKm, active[0].paceMaxSPerKm]
            : null,
      };
    });
  } else if (chrono && readings.length && elapsedValid) {
    timelineBasis = "lap-averages";
    timeline = readings.flatMap((l) => {
      const window = windows.get(l);
      if (!window) return [];
      const bound =
        (indices.get(l.index) ?? []).length === 1
          ? targets.filter(
              (t) => t.lapIndex === l.index || t.lapIndices?.includes(l.index),
            )
          : [];
      const offsets = targets.filter(
        (t) =>
          t.lapIndex === null &&
          !t.lapIndices?.length &&
          t.startOffsetS !== null &&
          t.endOffsetS !== null &&
          t.startOffsetS! <= window[0] &&
          window[1] <= t.endOffsetS!,
      );
      const targetForLap = [...bound, ...offsets];
      const range =
        targetForLap.length === 1
          ? ([targetForLap[0].paceMinSPerKm, targetForLap[0].paceMaxSPerKm] as [
              number,
              number,
            ])
          : null;
      return [
        {
          offsetS: window[0],
          paceSPerKm: l.paceSPerKm,
          heartRate: l.averageHR,
          targetRange: range,
        },
        {
          offsetS: window[1],
          paceSPerKm: l.paceSPerKm,
          heartRate: l.averageHR,
          targetRange: range,
        },
      ];
    });
    const discontinuous: AnalysisTimelinePoint[] = [];
    for (const [index, point] of timeline.entries()) {
      const previous = timeline[index - 1];
      if (index > 0 && index % 2 === 0 && point.offsetS > previous.offsetS)
        discontinuous.push({
          offsetS: (point.offsetS + previous.offsetS) / 2,
          paceSPerKm: null,
          heartRate: null,
          targetRange: null,
        });
      discontinuous.push(point);
    }
    timeline = discontinuous;
    warnings.push(
      "Timeline estimada por médias de volta e tempo elapsed; pontos não representam amostragem instantânea.",
    );
  }
  return {
    lapOrigin: input.evidence.lapOrigin,
    warmupLapCount: count,
    warmup: section(readings.slice(0, count)),
    remainder: section(readings.slice(count)),
    targets: comparisons,
    timeline,
    timelineBasis,
    targetOrigin: input.evidence.targetOrigin,
    warnings,
  };
}
