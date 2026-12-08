export type WorkoutLap = {
  id: string;
  index: number;
  startedAt: string | null;
  distanceM: number | null;
  elapsedS: number | null;
  movingS: number | null;
  pausedS: number | null;
  averageHR: number | null;
  maxHR: number | null;
  cadence: number | null;
  averagePower: number | null;
  elevationGainM: number | null;
  workoutStepIndex?: number | null;
};
export type WorkoutTargetStep = {
  id: string;
  label: string;
  type: "warmup" | "work" | "recovery" | "cooldown" | "rest" | "other";
  lapIndex: number | null;
  startOffsetS: number | null;
  endOffsetS: number | null;
  paceMinSPerKm: number;
  paceMaxSPerKm: number;
  repetition: number | null;
  source: string;
  originalStepIndex?: number | null;
  lapIndices?: number[];
};
export type WorkoutSample = {
  offsetS: number;
  paceSPerKm: number | null;
  heartRate: number | null;
};
export type WorkoutEvidence = {
  version: 1;
  lapOrigin: "chronological" | "aggregate" | "unavailable";
  targetOrigin: string | null;
  targets: WorkoutTargetStep[];
  samples: WorkoutSample[];
  warnings: string[];
};
export type WorkoutAnalysisInput = {
  id: string;
  name: string;
  sport: string;
  startedAt: string;
  distanceM: number;
  elapsedS: number;
  movingS: number | null;
  pauseCount: number | null;
  pausedS: number | null;
  elevationGainM: number | null;
  averageHR: number | null;
  maxHR: number | null;
  cadence: number | null;
  averagePower: number | null;
  strideLength: number | null;
  provider: string | null;
  laps: WorkoutLap[];
  evidence: WorkoutEvidence;
};
export type LapReading = WorkoutLap & {
  paceSPerKm: number | null;
  timeBasis: "moving" | "elapsed" | null;
  labels: ("short" | "zero" | "possible-recovery" | "missing")[];
};
export type LapSection = {
  laps: LapReading[];
  distanceM: number | null;
  durationS: number | null;
  paceSPerKm: number | null;
  averageHR: number | null;
  heartRateCoverage: number | null;
};
export type TargetComparison = {
  step: WorkoutTargetStep;
  lapId: string | null;
  paceSPerKm: number | null;
  status: "below" | "within" | "above" | "unmatched";
  matchBasis: "lap" | "time" | null;
  lapIds?:string[];
  distanceM?:number|null;
  durationS?:number|null;
  averageHR?:number|null;
};
export type AnalysisTimelinePoint = {
  offsetS: number;
  paceSPerKm: number | null;
  heartRate: number | null;
  targetRange: [number, number] | null;
};
export type AutomaticWorkoutAnalysis = {
  lapOrigin: WorkoutEvidence["lapOrigin"];
  warmupLapCount: number;
  warmup: LapSection;
  remainder: LapSection;
  targets: TargetComparison[];
  timeline: AnalysisTimelinePoint[];
  timelineBasis: "samples" | "lap-averages" | "unavailable";
  targetOrigin: string | null;
  warnings: string[];
};
export type WorkoutAnalysisResponse = {
  activity: WorkoutAnalysisInput;
  analysis: AutomaticWorkoutAnalysis;
};
