import "server-only";
import {
  acquireSyncLock,
  readLastAttempt,
  recordAttempt,
  releaseSyncLock,
} from "../db";
import { ensureAthletes, getAthlete } from "../athletes";
import { database } from "../db";
import {
  fromStravaActivity,
  importActivity,
  readProviderConnection,
  replaceActivityLaps,
} from "../activity-store";
import { stravaGet } from "./strava";

export async function syncStrava(athleteId: string) {
  await ensureAthletes();
  const athlete = await getAthlete(athleteId);
  if (!athlete) throw new Error("Atleta nao encontrado.");
  if (athlete.profile.demo)
    throw new Error("Perfis simulados nao podem sincronizar provedores.");
  const connectionId = await readProviderConnection(athleteId, "strava");
  if (!connectionId)
    throw new Error(
      "Conecte o Strava para este atleta antes de importar atividades.",
    );
  if (!(await acquireSyncLock(athleteId)))
    throw new Error(
      "Ja existe uma sincronizacao em andamento para este atleta.",
    );
  try {
    if (
      Date.now() - (await readLastAttempt(`strava:${athleteId}`)) <
      15 * 60_000
    )
      throw new Error("Sincronizacao Strava em cache por 15 minutos.");
    await recordAttempt(`strava:${athleteId}`);
    let imported = 0,
      merged = 0,
      lapsImported = 0;
    for (let page = 1; page <= 3; page++) {
      const raw = await stravaGet(
        connectionId,
        `/api/v3/athlete/activities?per_page=100&page=${page}`,
      );
      if (!Array.isArray(raw)) throw new Error("Resposta da Strava invalida.");
      for (let i = 0; i < raw.length; i++) {
        const item = raw[i] as Record<string, unknown>;
        const normalized = fromStravaActivity(item);
        const outcome = await importActivity(athleteId, normalized);
        if (outcome.merged) merged++;
        else imported++;
        if (page === 1 && i < 20) {
          try {
            const lapPayload = await stravaGet(
              connectionId,
              `/api/v3/activities/${encodeURIComponent(normalized.providerActivityId)}/laps`,
            );
            if (Array.isArray(lapPayload)) {
              const laps = lapPayload.map((value, index) => {
                const lap = value as Record<string, unknown>;
                const n = (key: string) =>
                  typeof lap[key] === "number" && Number.isFinite(lap[key])
                    ? (lap[key] as number)
                    : null;
                return {
                  id: lap.id == null ? undefined : String(lap.id),
                  index:
                    typeof lap.lap_index === "number"
                      ? lap.lap_index
                      : index + 1,
                  startedAt:
                    typeof lap.start_date === "string" ? lap.start_date : null,
                  distanceM: n("distance"),
                  elapsedS: n("elapsed_time"),
                  movingS: n("moving_time"),
                  pausedS:
                    n("elapsed_time") !== null && n("moving_time") !== null
                      ? Math.max(0, n("elapsed_time")! - n("moving_time")!)
                      : null,
                  elevationGainM: n("total_elevation_gain"),
                  averageHR: n("average_heartrate"),
                  maxHR: n("max_heartrate"),
                  cadence: n("average_cadence"),
                  averagePower: n("average_watts"),
                };
              });
              await replaceActivityLaps(
                athleteId,
                outcome.activityId,
                "strava",
                laps,
              );
              lapsImported += laps.length;
            }
          } catch {
            /* Strava lap endpoints can be unavailable or rate-limited; preserve activity summary. */
          }
        }
      }
      if (raw.length < 100) break;
    }
    return { ok: true, imported, merged, lapsImported };
  } finally {
    await releaseSyncLock(athleteId);
  }
}

export async function processStravaEvent(payload: Record<string, unknown>) {
  const owner = String(payload.owner_id ?? "");
  const connection = await database().execute({
    sql: "SELECT athlete_id FROM provider_connections WHERE provider='strava' AND external_athlete_id=? AND status='active'",
    args: [owner],
  });
  if (!connection.rows.length) return { matched: false };
  const athleteId = String(connection.rows[0].athlete_id);
  // Strava não documenta assinatura criptográfica no POST; um callback forjado não pode revogar credenciais.
  return { matched: true, athleteId };
}
