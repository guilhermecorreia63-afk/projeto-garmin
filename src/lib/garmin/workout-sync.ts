import "server-only";
import { database, readLastAttempt, recordAttempt } from "../db";
import { getAthleteApiKey } from "../athletes";
import {
  getNormalizedActivity,
  replaceActivityLaps,
  saveActivityEvidence,
} from "../activity-store";
import { createGarminClient, GarminError } from "./client";
import { parseGarminWorkoutEvidence } from "./workout-evidence";
import { parseGarminDetailSamples } from "./detail-samples";
import { decodeOriginalActivity } from "./original-activity";
import { bindRecordedTargets } from "./lap-target-binding";
import {
  decodeWorkoutEvidence,
  emptyWorkoutEvidence,
} from "../workout-evidence";
type Getter = (path: string) => Promise<unknown>;
export async function refreshGarminWorkout(
  athleteId: string,
  activityId: string,
  getter?: Getter,
  downloader?: (activityId: string) => Promise<Uint8Array>,
) {
  const activity = await getNormalizedActivity(athleteId, activityId);
  if (!activity) throw new GarminError(404, "Atividade não encontrada.");
  const source = activity.sources.find((s) => s.provider === "garmin");
  if (!source || !/^\d{1,20}$/.test(source.id))
    throw new GarminError(
      400,
      "Esta atividade não tem origem Garmin válida para atualizar detalhes.",
    );
  const cacheKey = `workout-execution-v3:${athleteId}:${activityId}`;
  if (Date.now() - (await readLastAttempt(cacheKey)) < 15 * 60 * 1000)
    return {
      ok: true,
      cached: true,
      targetSteps: activity.workoutEvidence.targets.length,
      lapCount: activity.laps.length,
    };
  const key = getter ? null : await getAthleteApiKey(athleteId);
  if (!getter && !key)
    throw new GarminError(400, "Conecte a Garmin na ficha do aluno.");
  const client = getter ? null : createGarminClient(key!);
  const get = getter ?? client!.get;
  const download = downloader ?? client?.downloadOriginal;
  await recordAttempt(cacheKey);
  let summary: unknown = null,
    workouts: unknown = null,
    details: unknown = null;
  const warnings: string[] = [];
  for (const kind of ["summary", "workouts", "details"] as const) {
    try {
      const payload = await get(
        `/activity-service/activity/${encodeURIComponent(source.id)}${kind === "summary" ? "" : `/${kind}`}`,
      );
      if (kind === "summary") summary = payload;
      else if (kind === "workouts") workouts = payload;
      else details = payload;
    } catch (error) {
      if (
        error instanceof GarminError &&
        [401, 403, 429].includes(error.status)
      )
        throw error;
      warnings.push(
        kind === "summary"
          ? "Resumo detalhado indisponível; métricas salvas foram preservadas."
          : kind === "workouts"
            ? "A API não disponibilizou o workout associado a esta atividade."
            : "Amostras detalhadas indisponíveis; métricas salvas preservadas.",
      );
    }
  }
  if (summary === null && workouts === null && details === null)
    throw new GarminError(
      502,
      "Detalhes Garmin indisponíveis. Dados salvos preservados.",
    );
  const sourceRow = await database().execute({
    sql: "SELECT source_json FROM activity_sources WHERE activity_id=? AND provider='garmin'",
    args: [activityId],
  });
  let old = emptyWorkoutEvidence();
  try {
    const stored = JSON.parse(String(sourceRow.rows[0]?.source_json ?? "{}"));
    old = decodeWorkoutEvidence(stored.workoutEvidence) ?? old;
  } catch {}
  if (workouts !== null && !Array.isArray(workouts)) {
    workouts = null;
    warnings.push(
      "Resposta de workout inesperada; referências anteriores preservadas.",
    );
  }
  const summaryData = parseGarminWorkoutEvidence(summary),
    targetData = parseGarminWorkoutEvidence(workouts);
  let reference = targetData.evidence.targets.length
    ? targetData.evidence
    : summaryData.evidence.targets.length
      ? summaryData.evidence
      : workouts !== null
        ? targetData.evidence
        : old;
  let actualLaps = summaryData.laps;
  let actualSamples = parseGarminDetailSamples(details, activity.startedAt);
  if (download) {
    try {
      const bytes = await download(source.id);
      const decoded = decodeOriginalActivity(bytes, activity.startedAt);
      if (decoded.laps.length) actualLaps = decoded.laps;
      if (decoded.samples.length) actualSamples = decoded.samples;
      const recorded = parseGarminWorkoutEvidence({
        steps: decoded.workoutSteps,
      }).evidence;
      if (recorded.targets.length) {
        reference = {
          ...recorded,
          targetOrigin: "Garmin · plano gravado no relógio durante a atividade",
        };
        const bound = bindRecordedTargets(
          reference.targets,
          actualLaps,
          activity.startedAt,
        );
        reference.targets = bound.targets;
        warnings.push(...bound.warnings);
      }
      warnings.push(...decoded.warnings);
    } catch (error) {
      if (
        error instanceof GarminError &&
        [401, 403, 429].includes(error.status)
      )
        throw error;
      warnings.push(
        "Laps do registro original indisponíveis; dados já importados e amostras preservados.",
      );
    }
  }
  const evidence = {
    ...summaryData.evidence,
    lapOrigin: actualLaps.length
      ? ("chronological" as const)
      : old.lapOrigin === "chronological" || summary === null
        ? old.lapOrigin
        : summaryData.evidence.lapOrigin,
    targetOrigin: reference.targetOrigin,
    targets: reference.targets,
    samples: actualSamples.length
      ? actualSamples
      : summaryData.evidence.samples.length
        ? summaryData.evidence.samples
        : old.samples,
    warnings: [
      ...new Set([
        ...summaryData.evidence.warnings.filter(
          (warning) =>
            !actualLaps.length || !warning.includes("splitSummaries"),
        ),
        ...targetData.evidence.warnings,
        ...warnings,
      ]),
    ].slice(0, 30),
  };
  if (actualLaps.length)
    await replaceActivityLaps(athleteId, activityId, "garmin", actualLaps);
  await saveActivityEvidence(
    athleteId,
    activityId,
    "garmin",
    evidence,
    new Date().toISOString(),
  );
  return {
    ok: true,
    cached: false,
    targetSteps: evidence.targets.length,
    lapCount: actualLaps.length || activity.laps.length,
    sampleCount: evidence.samples.length,
    warnings: evidence.warnings,
  };
}
