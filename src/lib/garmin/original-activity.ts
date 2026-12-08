import { Decoder, Stream } from "@garmin/fitsdk";
import { unzipSync } from "fflate";
import type { WorkoutLap, WorkoutSample } from "../workout-analysis-types";

const MAX_COMPRESSED = 20 * 1024 * 1024;
const MAX_UNCOMPRESSED = 25 * 1024 * 1024;
const MAX_RECORDS = 20_000;
const FIT_MAGIC = [0x2e, 0x46, 0x49, 0x54];

type Message = Record<string, unknown>;

export type OriginalActivityResult = {
  laps: WorkoutLap[];
  samples: WorkoutSample[];
  warnings: string[];
  workoutSteps: Record<string, unknown>[];
};

function fail(): never {
  throw new Error(
    "Não foi possível processar o arquivo de atividade original.",
  );
}

function isDate(value: unknown): value is Date {
  return value instanceof Date && Number.isFinite(value.getTime());
}

function number(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function date(value: unknown): Date | null {
  if (isDate(value)) return value;
  if (typeof value === "string" || typeof value === "number") {
    const parsed = new Date(value);
    if (Number.isFinite(parsed.getTime())) return parsed;
  }
  return null;
}

function fitBytes(bytes: Uint8Array): Uint8Array {
  if (bytes.length > MAX_COMPRESSED) fail();
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    bytes[2] === 0x03 &&
    bytes[3] === 0x04
  ) {
    try {
      let total = 0;
      const entries = unzipSync(bytes, {
        filter: (file) => {
          if (
            file.originalSize > MAX_UNCOMPRESSED ||
            total + file.originalSize > MAX_UNCOMPRESSED
          )
            fail();
          total += file.originalSize;
          return true;
        },
      });
      const fits = Object.entries(entries).filter(([name]) =>
        name.toLowerCase().endsWith(".fit"),
      );
      if (fits.length !== 1 || fits[0][1].length > MAX_UNCOMPRESSED) fail();
      return fits[0][1];
    } catch {
      return fail();
    }
  }
  if (bytes.length > MAX_UNCOMPRESSED) fail();
  return bytes;
}

export function normalizeDecodedMessages(
  messages: Record<string, unknown>,
  activityStart?: string,
): OriginalActivityResult {
  const warnings: string[] = [];
  const lapMessages = Array.isArray(messages.lapMesgs)
    ? (messages.lapMesgs as Message[])
    : [];
  const records = Array.isArray(messages.recordMesgs)
    ? (messages.recordMesgs as Message[])
    : [];
  const laps: WorkoutLap[] = lapMessages.map((message, ordinal) => {
    const messageIndex = number(message.messageIndex);
    const explicitIndex =
      messageIndex === null ? null : Math.trunc(messageIndex) & 0x0fff;
    const start = date(message.startTime) ?? date(message.timestamp);
    const elapsed = number(message.totalElapsedTime);
    const moving = number(message.totalTimerTime);
    const step = number(message.wktStepIndex);
    return {
      id: `original-lap-${ordinal + 1}`,
      index: explicitIndex === null ? ordinal + 1 : explicitIndex + 1,
      startedAt: start?.toISOString() ?? null,
      distanceM: number(message.totalDistance),
      elapsedS: elapsed,
      movingS: moving,
      pausedS:
        elapsed !== null && moving !== null
          ? Math.max(0, elapsed - moving)
          : null,
      averageHR: number(message.avgHeartRate),
      maxHR: number(message.maxHeartRate),
      cadence: number(message.avgRunningCadence) ?? number(message.avgCadence),
      averagePower: number(message.avgPower),
      elevationGainM: number(message.totalAscent),
      workoutStepIndex: step === null || step === 0xffff ? null : step,
    };
  });
  if (lapMessages.some((message) => number(message.messageIndex) === null))
    warnings.push(
      "Alguns voltas não possuem índice FIT; foi usada a ordem das mensagens.",
    );
  laps.sort(
    (a, b) =>
      (a.startedAt ?? "").localeCompare(b.startedAt ?? "") || a.index - b.index,
  );

  const stepMessages = Array.isArray(messages.workoutStepMesgs)
    ? (messages.workoutStepMesgs as Message[])
    : [];
  const workoutSteps = stepMessages
    .flatMap((message): Record<string, unknown>[] => {
      const index = number(message.messageIndex);
      if (index === null || index < 0 || index > 0x0fff) return [];
      const durationType = message.durationType;
      const targetType = message.targetType;
      let normalizedDuration: string | null = null;
      let durationValue: number | null = null;
      if (durationType === "time") {
        normalizedDuration = "TIME";
        durationValue = number(message.durationTime);
      } else if (durationType === "distance") {
        normalizedDuration = "DISTANCE";
        durationValue = number(message.durationDistance);
      } else if (durationType === "repeatUntilStepsCmplt") {
        normalizedDuration = "REPEAT_UNTIL_STEPS_CMPLT";
        durationValue = number(message.durationStep);
      }
      let normalizedTarget: string | null = null;
      let targetValue: number | null = null;
      let targetValueLow: number | null = null;
      let targetValueHigh: number | null = null;
      if (targetType === "speed") {
        normalizedTarget = "SPEED";
        targetValue =
          number(message.targetSpeedZone) ?? number(message.targetValue);
        targetValueLow = number(message.customTargetSpeedLow);
        targetValueHigh = number(message.customTargetSpeedHigh);
      } else if (targetType === "open") {
        normalizedTarget = "OPEN";
      } else if (targetType === "heartRate") {
        normalizedTarget = "HEART_RATE";
        targetValue =
          number(message.targetHrZone) ?? number(message.targetValue);
        targetValueLow = number(message.customTargetHeartRateLow);
        targetValueHigh = number(message.customTargetHeartRateHigh);
      }
      if (normalizedDuration === "REPEAT_UNTIL_STEPS_CMPLT")
        targetValue = number(message.repeatSteps);
      const intensity =
        typeof message.intensity === "string"
          ? message.intensity.toUpperCase()
          : null;
      return [
        {
          stepIndex: Math.trunc(index),
          name: `Passo ${Math.trunc(index) + 1}`,
          intensity,
          durationType: normalizedDuration,
          durationValue,
          targetType: normalizedTarget,
          targetValue,
          targetValueLow,
          targetValueHigh,
        },
      ];
    })
    .sort((a, b) => Number(a.stepIndex) - Number(b.stepIndex));

  const requestedStart = activityStart ? date(activityStart) : null;
  const firstRecord =
    records
      .map((record) => date(record.timestamp))
      .find((value) => value !== null) ?? null;
  const origin = requestedStart ?? firstRecord;
  const indexed = records
    .map((record) => ({ record, timestamp: date(record.timestamp) }))
    .filter((item) => item.timestamp !== null);
  const valid = indexed.filter(
    (item) => origin && item.timestamp!.getTime() >= origin.getTime(),
  );
  if (indexed.length !== valid.length)
    warnings.push(
      "Registros sem timestamp válido ou anteriores ao início foram ignorados.",
    );
  const stride = Math.max(1, Math.ceil(valid.length / MAX_RECORDS));
  const selected = valid.filter((_, index) => index % stride === 0);
  if (valid.length && selected[selected.length - 1] !== valid[valid.length - 1])
    selected.push(valid[valid.length - 1]);
  const samples: WorkoutSample[] = [];
  for (const item of selected) {
    const offsetS =
      (item.timestamp!.getTime() -
        (origin?.getTime() ?? item.timestamp!.getTime())) /
      1000;
    const speed =
      number(item.record.enhancedSpeed) ?? number(item.record.speed);
    const pace = speed !== null && speed > 0 ? 1000 / speed : null;
    const heartRate = number(item.record.heartRate);
    if (offsetS < 0 || offsetS > 864000) continue;
    const sample: WorkoutSample = {
      offsetS,
      paceSPerKm: pace !== null && pace > 0 && pace <= 7200 ? pace : null,
      heartRate:
        heartRate !== null && heartRate > 0 && heartRate <= 260
          ? heartRate
          : null,
    };
    if (samples[samples.length - 1]?.offsetS !== offsetS) samples.push(sample);
  }
  return { laps, samples, warnings, workoutSteps };
}

export function decodeOriginalActivity(
  bytes: Uint8Array,
  activityStart?: string,
): OriginalActivityResult {
  try {
    const fit = fitBytes(bytes);
    if (
      fit.length < 12 ||
      !FIT_MAGIC.every((byte, index) => fit[8 + index] === byte)
    )
      fail();
    const decoder = new Decoder(Stream.fromByteArray(Array.from(fit)));
    if (!decoder.isFIT() || !decoder.checkIntegrity()) fail();
    const { messages, errors } = decoder.read({
      applyScaleAndOffset: true,
      convertDateTimesToDates: true,
    });
    if (errors.length) fail();
    return normalizeDecodedMessages(
      messages as unknown as Record<string, unknown>,
      activityStart,
    );
  } catch {
    return fail();
  }
}
