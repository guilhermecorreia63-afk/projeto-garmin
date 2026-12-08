export type TrainingBlock = {
  id: string;
  position: number;
  type:
    "warmup" | "work" | "recovery" | "cooldown" | "steady" | "rest" | "other";
  targetDistanceM: number | null;
  targetDurationS: number | null;
  targetPaceMinSPerKm: number | null;
  targetPaceMaxSPerKm: number | null;
  label: string;
};

export type ActivityLap = {
  id: string;
  index: number;
  distanceM: number | null;
  elapsedS: number | null;
  movingS: number | null;
  pausedS: number | null;
  averageHR: number | null;
  maxHR: number | null;
  averageCadence: number | null;
  averagePower: number | null;
  elevationGainM: number | null;
  startedAt: string | null;
};

export type WorkoutActivity = {
  id: string;
  kind: string;
  distanceM: number;
  elapsedS: number;
  movingS: number | null;
  pauseCount?: number | null;
  pausedS?: number | null;
  averageHR: number | null;
  maxHR: number | null;
  elevationGainM: number | null;
  laps: ActivityLap[];
};

export type BlockLapMatch = {
  block: TrainingBlock;
  lap: ActivityLap | null;
  distanceM: number | null;
  timeS: number | null;
  paceMinPerKm: number | null;
  status: "below" | "within" | "above" | "rest" | "unmatched" | "missing";
};

export type SessionAnalysis = {
  matched: BlockLapMatch[];
  graph: {
    block: string;
    paceMinTarget: number | null;
    paceMaxTarget: number | null;
    targetRange: [number, number] | null;
    realPace: number | null;
    seconds: number | null;
    status: BlockLapMatch["status"];
  }[];
  withinTargetSeconds: number;
  targetCompliancePercentage: number | null;
};

const finitePositive = (value: number | null): value is number =>
  value !== null && Number.isFinite(value) && value > 0;

export function analyzeBlocks(
  blocks: TrainingBlock[],
  laps: ActivityLap[],
): SessionAnalysis {
  const orderedBlocks = [...blocks].sort(
    (a, b) => a.position - b.position || a.id.localeCompare(b.id),
  );
  const orderedLaps = [...laps].sort(
    (a, b) => a.index - b.index || a.id.localeCompare(b.id),
  );
  const matched = orderedBlocks.map((block, index): BlockLapMatch => {
    const lap = orderedLaps[index] ?? null;
    const distanceM =
      lap?.distanceM != null && finitePositive(lap.distanceM)
        ? lap.distanceM
        : null;
    const timeS = lap
      ? finitePositive(lap.movingS)
        ? lap.movingS
        : finitePositive(lap.elapsedS)
          ? lap.elapsedS
          : null
      : null;
    const paceMinPerKm =
      distanceM !== null && timeS !== null
        ? (timeS / distanceM) * (1000 / 60)
        : null;
    let status: BlockLapMatch["status"] = "missing";
    if (block.type === "rest") status = "rest";
    else if (!lap) status = "unmatched";
    else if (paceMinPerKm !== null) {
      if (
        block.targetPaceMinSPerKm !== null &&
        paceMinPerKm < block.targetPaceMinSPerKm / 60
      )
        status = "below";
      else if (
        block.targetPaceMaxSPerKm !== null &&
        paceMinPerKm > block.targetPaceMaxSPerKm / 60
      )
        status = "above";
      else
        status =
          block.targetPaceMinSPerKm === null &&
          block.targetPaceMaxSPerKm === null
            ? "missing"
            : "within";
    }
    return { block, lap, distanceM, timeS, paceMinPerKm, status };
  });
  // Pace targets are stored in seconds/km; graph pace is expressed in minutes/km.
  const graph = matched.map(({ block, paceMinPerKm, timeS, status }) => ({
    block: block.label,
    paceMinTarget:
      block.targetPaceMinSPerKm === null
        ? null
        : block.targetPaceMinSPerKm / 60,
    paceMaxTarget:
      block.targetPaceMaxSPerKm === null
        ? null
        : block.targetPaceMaxSPerKm / 60,
    targetRange:
      block.targetPaceMinSPerKm !== null && block.targetPaceMaxSPerKm !== null
        ? ([block.targetPaceMinSPerKm / 60, block.targetPaceMaxSPerKm / 60] as [
            number,
            number,
          ])
        : null,
    realPace: paceMinPerKm,
    seconds: timeS,
    status,
  }));
  const covered = matched.filter(
    (item) =>
      item.block.type !== "rest" &&
      item.lap &&
      item.timeS !== null &&
      item.paceMinPerKm !== null &&
      (item.block.targetPaceMinSPerKm !== null ||
        item.block.targetPaceMaxSPerKm !== null),
  );
  const withinTargetSeconds = covered
    .filter((item) => item.status === "within")
    .reduce((sum, item) => sum + item.timeS!, 0);
  const denominator = covered.reduce((sum, item) => sum + item.timeS!, 0);
  return {
    matched,
    graph,
    withinTargetSeconds,
    targetCompliancePercentage:
      denominator > 0 ? (withinTargetSeconds / denominator) * 100 : null,
  };
}

export function analyzePostWorkout(activity: WorkoutActivity) {
  const laps = activity.laps ?? [];
  const hasLaps = laps.length > 0;
  const pausedValues = laps
    .map((lap) => lap.pausedS)
    .filter(
      (value): value is number =>
        value !== null && Number.isFinite(value) && value > 0,
    );
  const pausedAvailable = laps.some(
    (lap) => lap.pausedS !== null && Number.isFinite(lap.pausedS),
  );
  const stopCount =
    hasLaps && pausedAvailable
      ? pausedValues.length
      : (activity.pauseCount ?? null);
  const stoppedTotalS = hasLaps
    ? pausedAvailable
      ? pausedValues.reduce((sum, value) => sum + value, 0)
      : null
    : activity.pausedS !== null &&
        activity.pausedS !== undefined &&
        Number.isFinite(activity.pausedS)
      ? Math.max(0, activity.pausedS)
      : activity.movingS !== null && Number.isFinite(activity.movingS)
        ? Math.max(0, activity.elapsedS - activity.movingS)
        : null;
  return {
    distanceM: Number.isFinite(activity.distanceM) ? activity.distanceM : null,
    elapsedS: Number.isFinite(activity.elapsedS) ? activity.elapsedS : null,
    movingS: activity.movingS,
    stoppedTotalS,
    stopCount,
    averageHR: activity.averageHR,
    maxHR: activity.maxHR,
    elevationGainM: activity.elevationGainM,
    heartRateSeries: laps.map((lap) => ({
      lap: lap.index,
      average: lap.averageHR,
      max: lap.maxHR,
    })),
    cadenceSeries: laps.map((lap) => ({
      lap: lap.index,
      value: lap.averageCadence,
    })),
    powerSeries: laps.map((lap) => ({
      lap: lap.index,
      value: lap.averagePower,
    })),
    climbSeries: laps.map((lap) => ({
      lap: lap.index,
      value: lap.elevationGainM,
    })),
  };
}

export type ActivityCandidate = {
  id: string;
  provider: string;
  athleteId: string;
  kind: string;
  startedAt: string;
  distanceM: number;
  elapsedS: number;
};

export type DeduplicationOptions = {
  startToleranceS?: number;
  distanceToleranceM?: number;
  distanceToleranceRatio?: number;
  durationToleranceS?: number;
  durationToleranceRatio?: number;
};

const sport = (kind: string) => {
  const value = kind.toLowerCase().replace(/[ -]/g, "_");
  if (/(run|jog)/.test(value)) return "run";
  if (/(cycl|bike)/.test(value)) return "cycling";
  if (/(swim)/.test(value)) return "swimming";
  if (/(walk|hike)/.test(value)) return "walk";
  return value;
};

export function deduplicateCandidates(
  a: ActivityCandidate,
  b: ActivityCandidate,
  options: DeduplicationOptions = {},
) {
  const startToleranceS = options.startToleranceS ?? 120;
  const distanceTolerance = Math.max(
    options.distanceToleranceM ?? 100,
    Math.max(a.distanceM, b.distanceM) *
      (options.distanceToleranceRatio ?? 0.01),
  );
  const durationTolerance = Math.max(
    options.durationToleranceS ?? 120,
    Math.max(a.elapsedS, b.elapsedS) * (options.durationToleranceRatio ?? 0.03),
  );
  const startA = Date.parse(a.startedAt),
    startB = Date.parse(b.startedAt);
  const isMirror =
    a.id !== b.id &&
    a.provider.toLowerCase() !== b.provider.toLowerCase() &&
    a.athleteId === b.athleteId &&
    sport(a.kind) === sport(b.kind) &&
    Number.isFinite(startA) &&
    Number.isFinite(startB) &&
    Math.abs(startA - startB) / 1000 <= startToleranceS &&
    Math.abs(a.distanceM - b.distanceM) <= distanceTolerance &&
    Math.abs(a.elapsedS - b.elapsedS) <= durationTolerance;
  return { isMirror };
}
