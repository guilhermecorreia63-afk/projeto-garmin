import { describe, expect, it } from "vitest";
import { Decoder, Encoder, Profile, Stream } from "@garmin/fitsdk";
import { zipSync } from "fflate";
import { decodeOriginalActivity } from "../src/lib/garmin/original-activity";

const epoch = new Date("2025-01-01T00:00:00.000Z");

function fitActivity(): Uint8Array {
  const encoder = new Encoder();
  encoder.onMesg(Profile.MesgNum.FILE_ID, {
    type: "activity",
    manufacturer: "development",
    product: 1,
    timeCreated: epoch,
  } as never);
  encoder.onMesg(Profile.MesgNum.LAP, {
    messageIndex: 0x1001,
    startTime: epoch,
    timestamp: new Date(epoch.getTime() + 60_000),
    totalElapsedTime: 65,
    totalTimerTime: 60,
    totalDistance: 1000,
    avgHeartRate: 150,
    maxHeartRate: 170,
    avgCadence: 80,
    avgPower: 200,
    totalAscent: 12,
    wktStepIndex: 2,
  } as never);
  encoder.onMesg(Profile.MesgNum.WORKOUT_STEP, {
    messageIndex: 2,
    durationType: "time",
    durationValue: 600_000,
    targetType: "speed",
    targetValue: 1,
    customTargetSpeedLow: 3.28,
    customTargetSpeedHigh: 4.1,
    customTargetValueLow: 3280,
    customTargetValueHigh: 4100,
    intensity: "active",
    notes: "texto privado",
  } as never);
  encoder.onMesg(Profile.MesgNum.WORKOUT_STEP, {
    messageIndex: 8,
    durationType: "repeatUntilStepsCmplt",
    durationValue: 2,
    targetType: "open",
    targetValue: 4,
    intensity: "rest",
    wktStepName: "nome privado",
  } as never);
  encoder.onMesg(Profile.MesgNum.RECORD, {
    timestamp: epoch,
    speed: 2,
    heartRate: 140,
    positionLat: 123,
    positionLong: 456,
  } as never);
  encoder.onMesg(Profile.MesgNum.RECORD, {
    timestamp: new Date(epoch.getTime() + 10_000),
    speed: 0,
    heartRate: 145,
  } as never);
  return encoder.close();
}

describe("decodeOriginalActivity", () => {
  it("decodifica FIT ZIP, preserva métricas oficiais e vincula wktStepIndex", () => {
    const result = decodeOriginalActivity(
      zipSync({ "activity.fit": fitActivity() }),
      epoch.toISOString(),
    );
    expect(result.laps).toHaveLength(1);
    expect(result.laps[0]).toMatchObject({
      index: 2,
      workoutStepIndex: 2,
      distanceM: 1000,
      elapsedS: 65,
      movingS: 60,
      pausedS: 5,
      averageHR: 150,
      cadence: 80,
      averagePower: 200,
      elevationGainM: 12,
    });
    expect(result.workoutSteps).toEqual([
      {
        stepIndex: 2,
        name: "Passo 3",
        intensity: "ACTIVE",
        durationType: "TIME",
        durationValue: 600,
        targetType: "SPEED",
        targetValue: 1,
        targetValueLow: 3.28,
        targetValueHigh: 4.1,
      },
      {
        stepIndex: 8,
        name: "Passo 9",
        intensity: "REST",
        durationType: "REPEAT_UNTIL_STEPS_CMPLT",
        durationValue: 2,
        targetType: "OPEN",
        targetValue: 4,
        targetValueLow: null,
        targetValueHigh: null,
      },
    ]);
    expect(result.samples).toEqual([
      { offsetS: 0, paceSPerKm: 500, heartRate: 140 },
      { offsetS: 10, paceSPerKm: null, heartRate: 145 },
    ]);
    expect(JSON.stringify(result)).not.toMatch(
      /positionLat|positionLong|123|456|notes|nome privado|texto privado|wktStepName/,
    );
  });

  it("decodifica FIT puro e rejeita magic, ZIP ambíguo, truncamento e CRC inválidos", () => {
    const fit = fitActivity();
    expect(decodeOriginalActivity(fit).samples).toHaveLength(2);
    const corrupt = fit.slice();
    corrupt[20] ^= 1;
    for (const bytes of [
      new Uint8Array([1, 2, 3]),
      fit.slice(0, -2),
      corrupt,
      zipSync({ "one.fit": fit, "two.fit": fit }),
    ]) {
      expect(() => decodeOriginalActivity(bytes)).toThrow(
        "Não foi possível processar",
      );
    }
  });

  it("gera FIT sintético validado pelo SDK", () => {
    const decoder = new Decoder(
      Stream.fromByteArray(Array.from(fitActivity())),
    );
    expect(decoder.checkIntegrity()).toBe(true);
  });
});
