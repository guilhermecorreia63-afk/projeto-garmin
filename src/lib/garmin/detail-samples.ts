import type { WorkoutSample } from "../workout-analysis-types";

const object = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

const finite = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;

function timestampMs(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return value;
}

export function parseGarminDetailSamples(
  input: unknown,
  activityStart?: string,
): WorkoutSample[] {
  const root = object(input);
  if (root.detailsAvailable !== true) return [];
  const descriptors = Array.isArray(root.metricDescriptors)
    ? root.metricDescriptors
    : [];
  const rows = Array.isArray(root.activityDetailMetrics)
    ? root.activityDetailMetrics.slice(0, 20000)
    : [];

  const expectedUnits: Record<string, string> = {
    sumElapsedDuration: "second",
    directSpeed: "mps",
    directHeartRate: "bpm",
    directTimestamp: "gmt",
  };
  const counts = new Map<string, number>();
  const validDescriptors: { index: number; key: string }[] = [];
  for (const item of descriptors) {
    const descriptor = object(item);
    const index = descriptor.metricsIndex;
    const key = descriptor.key;
    if (
      typeof index !== "number" ||
      !Number.isInteger(index) ||
      index < 0 ||
      index > 200 ||
      typeof key !== "string" ||
      !(key in expectedUnits)
    )
      continue;
    counts.set(key, (counts.get(key) ?? 0) + 1);
    const unit = object(descriptor.unit);
    if (unit.key === expectedUnits[key]) validDescriptors.push({ index, key });
  }
  const indices = new Map<string, number>();
  for (const descriptor of validDescriptors) {
    if (counts.get(descriptor.key) === 1) indices.set(descriptor.key, descriptor.index);
  }
  const elapsedIndex = indices.get("sumElapsedDuration");
  const timestampIndex = indices.get("directTimestamp");
  const speedIndex = indices.get("directSpeed");
  const heartRateIndex = indices.get("directHeartRate");
  const startMs =
    typeof activityStart === "string" && activityStart.trim()
      ? Date.parse(activityStart)
      : Number.NaN;
  const validStartMs = Number.isFinite(startMs) ? startMs : null;
  let firstTimestamp: number | null = null;
  const samples: WorkoutSample[] = [];

  for (const row of rows) {
    const metrics = object(row).metrics;
    if (!Array.isArray(metrics)) continue;
    const elapsed = elapsedIndex === undefined ? null : finite(metrics[elapsedIndex]);
    const timestamp =
      timestampIndex === undefined ? null : timestampMs(metrics[timestampIndex]);
    if (timestamp !== null && firstTimestamp === null) firstTimestamp = timestamp;
    let offsetS = elapsed !== null && elapsed >= 0 ? elapsed : null;
    if (offsetS === null && timestamp !== null) {
      const base = validStartMs ?? firstTimestamp;
      if (base !== null) offsetS = (timestamp - base) / 1000;
    }
    if (offsetS === null || !Number.isFinite(offsetS) || offsetS < 0 || offsetS > 864000)
      continue;

    const speed = speedIndex === undefined ? null : finite(metrics[speedIndex]);
    const heartRate = heartRateIndex === undefined ? null : finite(metrics[heartRateIndex]);
    const pace = speed !== null && speed > 0 ? 1000 / speed : null;
    samples.push({
      offsetS,
      paceSPerKm: pace !== null && Number.isFinite(pace) && pace <= 7200 ? pace : null,
      heartRate: heartRate !== null && heartRate >= 0 ? heartRate : null,
    });
  }

  samples.sort((a, b) => a.offsetS - b.offsetS);
  const unique: WorkoutSample[] = [];
  let previousOffset: number | null = null;
  for (const sample of samples) {
    if (sample.offsetS === previousOffset) continue;
    unique.push(sample);
    previousOffset = sample.offsetS;
  }
  return unique;
}
