import { describe, expect, it } from "vitest";
import { parseGarminDetailSamples } from "../src/lib/garmin/detail-samples";

const response = (metricDescriptors: unknown[], metrics: unknown[]) => ({
  detailsAvailable: true,
  metricDescriptors,
  activityDetailMetrics: metrics.map((values) => ({ metrics: values })),
});

describe("parseGarminDetailSamples", () => {
  it("decodifica descritores em índices embaralhados e ignora unit.factor", () => {
    const input = response(
      [
        { metricsIndex: 3, key: "directHeartRate", unit: { key: "bpm", factor: 1 } },
        { metricsIndex: 0, key: "sumDistance", unit: { key: "meter", factor: 100 } },
        { metricsIndex: 2, key: "directSpeed", unit: { key: "mps", factor: 0.1 } },
        { metricsIndex: 1, key: "sumElapsedDuration", unit: { key: "second", factor: 1000 } },
      ],
      [[13011.35, 0, 3.322, 144]],
    );
    expect(parseGarminDetailSamples(input)).toEqual([
      { offsetS: 0, paceSPerKm: 1000 / 3.322, heartRate: 144 },
    ]);
  });

  it("usa somente as chaves conhecidas, limita offsets e remove amostras duplicadas", () => {
    const input = response(
      [
        { metricsIndex: 0, key: "sumElapsedDuration", unit: { key: "second" } },
        { metricsIndex: 1, key: "directSpeed", unit: { key: "mps" } },
        { metricsIndex: 2, key: "directHeartRate", unit: { key: "bpm" } },
      ],
      [
        [2, 0, 150],
        [1, 3.322, 145],
        [-1, 4, 130],
        [864001, 4, 130],
        [3, 0.1, 120],
        [4, Infinity, -1],
      ],
    );
    expect(parseGarminDetailSamples(input)).toEqual([
      { offsetS: 1, paceSPerKm: 1000 / 3.322, heartRate: 145 },
      { offsetS: 2, paceSPerKm: null, heartRate: 150 },
      { offsetS: 3, paceSPerKm: null, heartRate: 120 },
      { offsetS: 4, paceSPerKm: null, heartRate: null },
    ]);
  });

  it("ignora descritores ambíguos e unidades não reconhecidas", () => {
    const input = response(
      [
        { metricsIndex: 0, key: "sumElapsedDuration", unit: { key: "second" } },
        { metricsIndex: 1, key: "directSpeed", unit: { key: "kmh" } },
        { metricsIndex: 2, key: "directHeartRate", unit: { key: "bpm" } },
        { metricsIndex: 3, key: "directHeartRate", unit: { key: "bpm" } },
      ],
      [[10, 3, 150, 160]],
    );
    expect(parseGarminDetailSamples(input)).toEqual([
      { offsetS: 10, paceSPerKm: null, heartRate: null },
    ]);
  });

  it("usa timestamp GMT como fallback com início válido ou primeira timestamp válida", () => {
    const input = response(
      [
        { metricsIndex: 0, key: "directTimestamp", unit: { key: "gmt" } },
        { metricsIndex: 1, key: "directSpeed", unit: { key: "mps" } },
      ],
      [[1796681832000, 3.322], [1796681837000, 0]],
    );
    expect(parseGarminDetailSamples(input, "2026-12-07T22:17:12.000Z")).toEqual([
      { offsetS: 0, paceSPerKm: 1000 / 3.322, heartRate: null },
      { offsetS: 5, paceSPerKm: null, heartRate: null },
    ]);
    expect(parseGarminDetailSamples(input)).toEqual([
      { offsetS: 0, paceSPerKm: 1000 / 3.322, heartRate: null },
      { offsetS: 5, paceSPerKm: null, heartRate: null },
    ]);
    expect(parseGarminDetailSamples(response([], [[1]]))).toEqual([]);
  });

  it("não inventa samples sem offset e não retorna campos fora do schema", () => {
    const input = response(
      [
        { metricsIndex: 0, key: "directSpeed", unit: { key: "mps" } },
        { metricsIndex: 1, key: "directHeartRate", unit: { key: "bpm" } },
        { metricsIndex: 2, key: "directTimestamp", unit: { key: "gmt" } },
      ],
      [[3, 150, "bad"]],
    );
    expect(parseGarminDetailSamples(input)).toEqual([]);
    const output = parseGarminDetailSamples(
      response(
        [
          { metricsIndex: 0, key: "sumElapsedDuration", unit: { key: "second" } },
          { metricsIndex: 1, key: "directSpeed", unit: { key: "mps" } },
        ],
        [[0, 3.322]],
      ),
    );
    expect(Object.keys(output[0]).sort()).toEqual(["heartRate", "offsetS", "paceSPerKm"]);
    expect(parseGarminDetailSamples({ detailsAvailable: false })).toEqual([]);
  });
});
