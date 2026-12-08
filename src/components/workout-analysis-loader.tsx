"use client";
import { useEffect, useState } from "react";
import AutomaticWorkoutAnalysisView from "./automatic-workout-analysis";
import type { WorkoutAnalysisResponse } from "@/lib/workout-analysis-types";
export default function WorkoutAnalysisLoader({
  endpoint,
  refreshEndpoint,
}: {
  endpoint: string;
  refreshEndpoint?: string;
}) {
  const [data, setData] = useState<WorkoutAnalysisResponse | null>(null),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true),
    [revision, setRevision] = useState(0),
    [refreshing, setRefreshing] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    setData(null);
    fetch(endpoint, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok)
          throw new Error(body.error || "Não foi possível abrir a análise.");
        return body;
      })
      .then((body) => {
        if (!controller.signal.aborted) setData(body);
      })
      .catch((e) => {
        if (!controller.signal.aborted)
          setError(e instanceof Error ? e.message : "Análise indisponível.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [endpoint, revision]);
  async function refresh() {
    if (!refreshEndpoint) return;
    setRefreshing(true);
    setError("");
    try {
      const response = await fetch(refreshEndpoint, { method: "POST" });
      const body = await response.json();
      if (!response.ok)
        throw new Error(
          body.error || "Não foi possível atualizar os detalhes.",
        );
      setRevision((v) => v + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível atualizar.");
    } finally {
      setRefreshing(false);
    }
  }
  return (
    <div className="workout-analysis-loader">
      {loading && (
        <p role="status">Lendo atividade e referências sincronizadas…</p>
      )}
      {error && <p role="alert">{error}</p>}
      {data && (
        <AutomaticWorkoutAnalysisView
          key={data.activity.id + ":" + revision}
          data={data}
        />
      )}
      <div className="workout-analysis-loader-actions">
        {error && (
          <button type="button" onClick={() => setRevision((v) => v + 1)}>
            Tentar novamente
          </button>
        )}
        {refreshEndpoint && (
          <button
            type="button"
            disabled={refreshing || loading}
            onClick={() => void refresh()}
          >
            {refreshing
              ? "Atualizando detalhes…"
              : "Atualizar detalhes Garmin pela API"}
          </button>
        )}
      </div>
    </div>
  );
}
