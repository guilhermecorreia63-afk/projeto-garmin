import "server-only";
import { z } from "zod";
import {
  acquireSyncLock,
  readLastAttempt,
  readSnapshot,
  recordAttempt,
  releaseSyncLock,
  saveSnapshot,
} from "../db";
import { dayKey, shiftDay } from "../dates";
import type { Activity, Health } from "../types";
import { createGarminClient, GarminError } from "./client";
import { parseActivity, parseHealth } from "./parsers";
import {
  ensureAthletes,
  getAthlete,
  getAthleteApiKey,
  savePhysiologicalAlerts,
} from "../athletes";
import { physiologicalAlerts } from "../consultation";
import { importGarminActivity } from "../activity-store";
import { refreshGarminWorkout } from "./workout-sync";

export async function synchronize(athleteId = "guilherme") {
  await ensureAthletes();
  const managed = await getAthlete(athleteId);
  if (!managed) throw new GarminError(404, "Aluno nao encontrado.");
  if (managed.profile.demo)
    throw new GarminError(400, "Perfis simulados nao consultam a Garmin.");
  const key = await getAthleteApiKey(athleteId);
  if (!key)
    throw new GarminError(
      400,
      "Cadastre a chave Garmin pela ficha do aluno e clique em sincronizar.",
    );
  const garminClient = createGarminClient(key);
  const { get: garminGet } = garminClient;
  if (!(await acquireSyncLock(athleteId)))
    throw new GarminError(409, "Uma sincronizacao ja esta em andamento.");
  try {
    const before = await readSnapshot(athleteId);
    if (Date.now() - (await readLastAttempt(athleteId)) < 15 * 60 * 1000)
      throw new GarminError(
        429,
        "Cache de 15 minutos ativo. Seus dados salvos continuam disponiveis.",
      );
    await recordAttempt(athleteId);
    const today = dayKey(
      new Date(),
      process.env.ATHLETE_TIMEZONE || "America/Sao_Paulo",
    );
    const start = shiftDay(today, -89);
    const errors: string[] = [];
    let coverageStart = before.coverageStart,
      coverageEnd = before.coverageEnd;
    let activities = before.athlete.activities;
    let newlyImported: Activity[] = [];
    let successes = 0;
    const deadline = Date.now() + 160000;
    try {
      const imported: Activity[] = [];
      let complete = false;
      for (let page = 0; page < 5; page++) {
        const params = new URLSearchParams({
          start: String(page * 100),
          limit: "100",
          startDate: start,
          endDate: today,
          sortOrder: "desc",
        });
        const raw = z
          .array(z.unknown())
          .parse(
            await garminGet(
              `/activitylist-service/activities/search/activities?${params}`,
            ),
          );
        let invalid = 0;
        for (const row of raw) {
          try {
            imported.push(parseActivity(row));
          } catch {
            invalid++;
          }
        }
        if (invalid)
          throw new Error(
            "Atividades com formato inesperado. Historico anterior preservado.",
          );
        if (raw.length < 100) {
          complete = true;
          break;
        }
        if (Date.now() > deadline) break;
      }
      const retained = before.athlete.activities.filter(
        (a) => dayKey(new Date(a.start)) < start,
      );
      activities = Array.from(
        new Map([...retained, ...imported].map((a) => [a.id, a])).values(),
      ).sort((a, b) => b.start.localeCompare(a.start));
      newlyImported = imported;
      coverageStart = complete
        ? before.coverageStart &&
          before.coverageEnd &&
          before.coverageEnd >= shiftDay(start, -1) &&
          before.coverageStart < start
          ? before.coverageStart
          : start
        : null;
      coverageEnd = today;
      if (!complete)
        errors.push(
          "Historico de atividades parcial. ACWR desativado ate cobertura completa.",
        );
      successes++;
    } catch (error) {
      if (
        error instanceof GarminError &&
        [401, 403, 429].includes(error.status)
      )
        throw error;
      const reason =
        error instanceof GarminError
          ? `HTTP ${error.status}`
          : error instanceof z.ZodError
            ? "resposta fora do schema"
            : error instanceof TypeError
              ? "falha de rede"
              : "dados de atividade inválidos";
      errors.push(
        `Atividades Garmin não atualizadas (${reason}); histórico anterior preservado.`,
      );
    }
    const health = new Map(before.athlete.health.map((h) => [h.date, h]));
    for (let d = 0; d < 14 && Date.now() < deadline; d++) {
      const date = shiftDay(today, -d);
      const old = health.get(date);
      if (d > 1 && old?.sleepSeconds && old.rhr !== null) continue;
      let daily: unknown = null,
        sleep: unknown = null;
      for (const kind of ["daily", "sleep"] as const) {
        try {
          const result = await garminGet(
            kind === "daily"
              ? `/usersummary-service/usersummary/daily?calendarDate=${date}`
              : `/sleep-service/sleep/dailySleep?date=${date}`,
          );
          if (kind === "daily") daily = result;
          else sleep = result;
          successes++;
        } catch (error) {
          if (
            error instanceof GarminError &&
            [401, 403, 429].includes(error.status)
          )
            throw error;
          errors.push(
            `${kind === "daily" ? "Saude" : "Sono"} de ${date} indisponivel.`,
          );
        }
      }
      if (daily !== null || sleep !== null) {
        try {
          const parsed = parseHealth(date, daily, sleep);
          const merged = { ...parsed };
          for (const key of Object.keys(parsed) as (keyof Health)[]) {
            if (key !== "date" && merged[key] === null && old?.[key] != null)
              Object.assign(merged, { [key]: old[key] });
          }
          health.set(date, merged);
        } catch {
          errors.push(
            `Dados de ${date} com formato inesperado; registro anterior preservado.`,
          );
        }
      }
    }
    if (!successes)
      throw new GarminError(
        502,
        "Nenhum dado foi atualizado. Cache anterior preservado.",
      );
    const snapshot = {
      athlete: {
        ...before.athlete,
        activities,
        health: [...health.values()].sort((a, b) =>
          b.date.localeCompare(a.date),
        ),
        coverageStart,
        coverageEnd,
      },
      lastSync: new Date().toISOString(),
      errors,
      coverageStart,
      coverageEnd,
    };
    let details = 0,
      stopDetails = false;
    for (const activity of newlyImported) {
      const imported = await importGarminActivity(athleteId, activity);
      if (
        !stopDetails &&
        details < 5 &&
        /run/i.test(activity.type) &&
        Date.now() < deadline
      ) {
        details++;
        try {
          await refreshGarminWorkout(
            athleteId,
            imported.activityId,
            garminGet,
            garminClient.downloadOriginal,
          );
        } catch (error) {
          if (
            error instanceof GarminError &&
            [401, 403, 429].includes(error.status)
          ) {
            errors.push(
              "Limite/permissão Garmin nos detalhes; atividades importadas preservadas.",
            );
            stopDetails = true;
          } else
            errors.push(
              "Detalhes de um treino indisponíveis; resumo preservado.",
            );
        }
      }
    }
    await saveSnapshot(snapshot, athleteId);
    await savePhysiologicalAlerts(
      athleteId,
      physiologicalAlerts(snapshot.athlete),
    );
    return {
      ok: true,
      activities: activities.length,
      healthDays: health.size,
      warnings: errors,
    };
  } finally {
    await releaseSyncLock(athleteId);
  }
}
