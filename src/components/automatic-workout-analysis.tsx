"use client";

import { Fragment, useId, useState } from "react";
import {
  Area,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  analyzeWorkout,
  checkLapPace,
  formatLapPace,
} from "../lib/automatic-workout-analysis";
import type {
  AutomaticWorkoutAnalysis,
  LapReading,
  LapSection as LapSectionData,
  WorkoutAnalysisResponse,
} from "../lib/workout-analysis-types";

type Props = { data: WorkoutAnalysisResponse };
type Mode = "targets" | "laps";
type Draft = { min: string; max: string; message: string };

function pace(value: number | null | undefined) {
  return value == null || !Number.isFinite(value) ? "—" : formatLapPace(value);
}

function duration(value: number | null | undefined) {
  if (value == null || !Number.isFinite(value) || value < 0) return "—";
  const total = Math.round(value);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

function parsePace(value: string) {
  const match = value.trim().match(/^(\d+):([0-5]\d)$/);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

function statusLabel(status: string) {
  return (
    (
      {
        below: "Mais rápido",
        within: "Dentro da faixa",
        above: "Mais lento",
        unmatched: "Sem correspondência",
        missing: "Sem dados",
      } as Record<string, string>
    )[status] ?? "Sem correspondência"
  );
}

function LapTable({
  laps,
  selectedLap,
  onSelect,
  draft,
  onDraft,
  onApply,
}: {
  laps: LapReading[];
  selectedLap: string | null;
  onSelect: (lap: LapReading) => void;
  draft: Draft;
  onDraft: (draft: Draft) => void;
  onApply: () => void;
}) {
  if (!laps.length)
    return (
      <p className="awa-empty">Não há parciais disponíveis para esta seção.</p>
    );
  return (
    <div className="awa-table-wrap">
      <table className="awa-table">
        <thead>
          <tr>
            <th>Parcial</th>
            <th>Distância</th>
            <th>Duração</th>
            <th>Ritmo médio (min/km)</th>
            <th>FC média</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {laps.map((lap) => (
            <Fragment key={lap.id}>
              <tr>
                <td data-label="Parcial">
                  #{lap.index}
                  {lap.labels.length > 0 && (
                    <span className="awa-lap-labels">
                      {lap.labels
                        .map(
                          (label) =>
                            ({
                              short: "Curta",
                              zero: "Zerada",
                              "possible-recovery": "Possível recuperação",
                              missing: "Sem dados",
                            })[label],
                        )
                        .join(" · ")}
                    </span>
                  )}
                </td>
                <td data-label="Distância">
                  {lap.distanceM == null
                    ? "—"
                    : `${(lap.distanceM / 1000).toFixed(2)} km`}
                </td>
                <td data-label="Duração">
                  {duration(
                    lap.timeBasis === "moving" ? lap.movingS : lap.elapsedS,
                  )}
                </td>
                <td data-label="Ritmo médio">{pace(lap.paceSPerKm)}</td>
                <td data-label="FC média">
                  {lap.averageHR == null
                    ? "—"
                    : `${Math.round(lap.averageHR)} bpm`}
                </td>
                <td className="awa-action-cell">
                  {lap.paceSPerKm != null && (
                    <button
                      type="button"
                      className="awa-text-button"
                      onClick={() => onSelect(lap)}
                      aria-expanded={selectedLap === lap.id}
                    >
                      Checar faixa
                    </button>
                  )}
                </td>
              </tr>
              {selectedLap === lap.id && (
                <tr>
                  <td className="awa-editor-cell" colSpan={6}>
                    <div className="awa-range-editor">
                      <strong>Faixa para a parcial #{lap.index}</strong>
                      <label>
                        Mínimo (mais rápido)
                        <input
                          inputMode="numeric"
                          aria-label="Ritmo mínimo"
                          placeholder="5:00"
                          value={draft.min}
                          onChange={(event) =>
                            onDraft({
                              ...draft,
                              min: event.target.value,
                              message: "",
                            })
                          }
                        />
                      </label>
                      <label>
                        Máximo (mais lento)
                        <input
                          inputMode="numeric"
                          aria-label="Ritmo máximo"
                          placeholder="5:30"
                          value={draft.max}
                          onChange={(event) =>
                            onDraft({
                              ...draft,
                              max: event.target.value,
                              message: "",
                            })
                          }
                        />
                      </label>
                      <button
                        type="button"
                        className="awa-small-button"
                        onClick={onApply}
                      >
                        Aplicar faixa
                      </button>
                      <button
                        type="button"
                        className="awa-small-button"
                        onClick={() =>
                          onDraft({ min: "", max: "", message: "" })
                        }
                      >
                        Limpar
                      </button>
                      {draft.message && <p role="status">{draft.message}</p>}
                      <small>
                        Comparação da média da parcial; não mede segundos dentro
                        da meta.
                      </small>
                    </div>
                  </td>
                </tr>
              )}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function AutomaticWorkoutAnalysisView({ data }: Props) {
  const warmupId = useId();
  const activity = data.activity;
  const targetsAvailable = activity.evidence.targets.length > 0;
  const [mode, setMode] = useState<Mode>(targetsAvailable ? "targets" : "laps");
  const [warmupCount, setWarmupCount] = useState(
    data.analysis.lapOrigin === "chronological" && activity.laps.length > 1
      ? 1
      : 0,
  );
  const [selectedLap, setSelectedLap] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>({ min: "", max: "", message: "" });
  const [fullPaceScale, setFullPaceScale] = useState(false);
  const derived: AutomaticWorkoutAnalysis = analyzeWorkout(
    activity,
    warmupCount,
  );
  const laps = [...derived.warmup.laps, ...derived.remainder.laps];
  const graphPoints = derived.timeline;
  const chartReady =
    graphPoints.length > 1 &&
    graphPoints.some((point) => point.targetRange !== null) &&
    graphPoints.some((point) => point.paceSPerKm !== null);
  const paceValues = graphPoints
    .flatMap((point) => [point.paceSPerKm, ...(point.targetRange ?? [])])
    .filter((value): value is number => value !== null);
  const actualPaces = graphPoints
    .map((point) => point.paceSPerKm)
    .filter((value): value is number => value !== null)
    .sort((a, b) => a - b);
  const targetPaces = graphPoints.flatMap((point) => point.targetRange ?? []);
  const focusedMax =
    Math.max(
      actualPaces[Math.floor(actualPaces.length * 0.95)] ?? 0,
      ...targetPaces,
    ) * 1.15;
  const yDomain: [number, number] = paceValues.length
    ? [
        Math.min(...paceValues) * 0.92,
        fullPaceScale ? Math.max(...paceValues) * 1.08 : focusedMax,
      ]
    : [0, 1];

  const selectLap = (lap: LapReading) => {
    setSelectedLap((current) => (current === lap.id ? null : lap.id));
    setDraft({ min: "", max: "", message: "" });
  };
  const validateDraft = () => {
    if (!draft.min && !draft.max) return;
    const min = parsePace(draft.min);
    const max = parsePace(draft.max);
    if (
      min == null ||
      max == null ||
      min <= 0 ||
      max <= 0 ||
      min > 7200 ||
      max > 7200
    ) {
      setDraft((current) => ({
        ...current,
        message:
          "Informe ritmos entre 0:01 e 120:00, no formato m:ss e com segundos entre 00 e 59.",
      }));
      return;
    }
    if (min > max) {
      setDraft((current) => ({
        ...current,
        message: "O ritmo mínimo não pode ser mais lento que o máximo.",
      }));
      return;
    }
    const lap = laps.find((item) => item.id === selectedLap);
    if (lap) {
      try {
        const result = checkLapPace(lap, min, max);
        setDraft((current) => ({
          ...current,
          message: `Ritmo médio ${pace(result.paceSPerKm)}: ${statusLabel(result.status)}. Limites inclusivos.`,
        }));
      } catch {
        setDraft((current) => ({
          ...current,
          message:
            "Não foi possível comparar esta faixa. Revise os limites informados.",
        }));
      }
    }
  };

  return (
    <section className="awa" data-testid="automatic-workout-analysis">
      <header className="awa-header">
        <div>
          <span className="awa-eyebrow">ANÁLISE AUTOMÁTICA</span>
          <h2>{activity.name}</h2>
          <p>
            {new Date(activity.startedAt).toLocaleString("pt-BR", {
              dateStyle: "long",
              timeStyle: "short",
            })}{" "}
            · {activity.provider ?? "Origem não informada"}
          </p>
        </div>
        <div className="awa-header-stats">
          <strong>
            {(activity.distanceM / 1000).toFixed(2)} <small>km</small>
          </strong>
          <span>{duration(activity.elapsedS)} decorridos</span>
        </div>
      </header>

      <section className="awa-summary" aria-label="Resumo pós-treino">
        <div>
          <span>Tempo em movimento</span>
          <strong>{duration(activity.movingS)}</strong>
        </div>
        <div>
          <span>Pausas</span>
          <strong>
            {activity.pauseCount ?? "—"}
            {activity.pausedS != null ? ` · ${duration(activity.pausedS)}` : ""}
          </strong>
        </div>
        <div>
          <span>Elevação</span>
          <strong>
            {activity.elevationGainM == null
              ? "—"
              : `${Math.round(activity.elevationGainM)} m`}
          </strong>
        </div>
        <div>
          <span>FC média / máxima</span>
          <strong>
            {activity.averageHR == null
              ? "—"
              : `${Math.round(activity.averageHR)} / ${activity.maxHR == null ? "—" : Math.round(activity.maxHR)} bpm`}
          </strong>
        </div>
        <div>
          <span>Potência média</span>
          <strong>
            {activity.averagePower == null
              ? "—"
              : `${Math.round(activity.averagePower)} W`}
          </strong>
        </div>
        <div>
          <span>Cadência média</span>
          <strong>
            {activity.cadence == null
              ? "—"
              : `${Math.round(activity.cadence)} ${activity.provider === "strava" ? "unid. da fonte" : "spm"}`}
          </strong>
        </div>
        <div>
          <span>Passada média</span>
          <strong>
            {activity.strideLength == null
              ? "—"
              : `${activity.strideLength.toFixed(1)} cm`}
          </strong>
        </div>
      </section>

      {(derived.warnings.length > 0 ||
        derived.lapOrigin !== "chronological") && (
        <aside
          className="awa-notices"
          aria-label="Avisos de qualidade dos dados"
        >
          {derived.lapOrigin !== "chronological" && (
            <p>
              {derived.lapOrigin === "aggregate"
                ? "As parciais são agregadas; a ordem cronológica não está confirmada."
                : "Não há parciais cronológicas disponíveis."}
            </p>
          )}
          {derived.warnings.map((warning, index) => (
            <p key={`${index}-${warning}`}>{warning}</p>
          ))}
        </aside>
      )}

      <nav className="awa-modes" role="radiogroup" aria-label="Modo de análise">
        <button
          type="button"
          role="radio"
          aria-checked={mode === "targets"}
          disabled={!targetsAvailable}
          className={mode === "targets" ? "is-active" : ""}
          onClick={() => setMode("targets")}
        >
          Alvos sincronizados
        </button>
        <button
          type="button"
          role="radio"
          aria-checked={mode === "laps"}
          className={mode === "laps" ? "is-active" : ""}
          onClick={() => setMode("laps")}
        >
          Leitura por parciais
        </button>
      </nav>

      {mode === "targets" ? (
        <>
          <section className="awa-card">
            <div className="awa-section-head">
              <div>
                <span className="awa-eyebrow">PLANEJADO × REALIZADO</span>
                <h3>Alvos do treino</h3>
                <p>
                  Origem dos alvos: {derived.targetOrigin ?? "não informada"}
                </p>
              </div>
            </div>
            <div className="awa-target-list">
              {derived.targets.map(
                (
                  {
                    step,
                    paceSPerKm,
                    status,
                    lapId,
                    lapIds,
                    distanceM,
                    durationS,
                    averageHR,
                  },
                  index,
                ) => (
                  <article className="awa-target" key={`${step.id}-${index}`}>
                    <div>
                      <strong>{step.label || `Etapa ${index + 1}`}</strong>
                      <span>
                        {
                          {
                            warmup: "Aquecimento",
                            work: "Trabalho",
                            recovery: "Recuperação",
                            cooldown: "Desaquecimento",
                            rest: "Descanso",
                            other: "Outro",
                          }[step.type]
                        }{" "}
                        ·{" "}
                        {step.repetition != null
                          ? `repetição ${step.repetition}`
                          : "sem repetição"}{" "}
                        · {step.source}
                      </span>
                    </div>
                    <div>
                      <small>Meta</small>
                      <strong>
                        {pace(step.paceMinSPerKm)}–{pace(step.paceMaxSPerKm)}
                      </strong>
                    </div>
                    <div>
                      <small>Real</small>
                      <strong>{pace(paceSPerKm)}</strong>
                      {lapId && (
                        <small>
                          {(lapIds?.length ?? 1) > 1 ? "Laps" : "Lap"}{" "}
                          {(lapIds ?? [lapId])
                            .map(
                              (id) =>
                                activity.laps.find((l) => l.id === id)?.index,
                            )
                            .filter((index) => index !== undefined)
                            .join(", ")}
                        </small>
                      )}
                      {distanceM != null && (
                        <small>
                          {Math.round(distanceM)} m · {duration(durationS)}
                          {averageHR != null
                            ? ` · ${Math.round(averageHR)} bpm`
                            : ""}
                        </small>
                      )}
                    </div>
                    <span className={`awa-status awa-status-${status}`}>
                      {statusLabel(status)}
                    </span>
                  </article>
                ),
              )}
            </div>
            {chartReady && (
              <div className="awa-graph-options">
                <label>
                  <input
                    type="checkbox"
                    checked={fullPaceScale}
                    onChange={(event) => setFullPaceScale(event.target.checked)}
                  />
                  Escala completa do ritmo
                </label>
                {!fullPaceScale && (
                  <small>
                    Escala focada nos ritmos mais frequentes. As amostras foram
                    preservadas; ative a escala completa para incluir ritmos
                    muito lentos e picos.
                  </small>
                )}
              </div>
            )}
            {chartReady ? (
              <div
                className="awa-chart"
                role="img"
                aria-label="Ritmo durante o treino e faixa-alvo sincronizada"
              >
                <p>
                  {derived.timelineBasis === "samples"
                    ? "Amostras sincronizadas"
                    : "Médias por parcial, não ritmo instantâneo"}
                </p>
                <ResponsiveContainer width="100%" height={230}>
                  <ComposedChart
                    data={graphPoints}
                    margin={{ top: 10, right: 15, bottom: 10, left: 5 }}
                  >
                    <XAxis
                      type="number"
                      dataKey="offsetS"
                      domain={["dataMin", "dataMax"]}
                      tickFormatter={(value: number) => duration(value)}
                      tick={{ fill: "var(--muted)", fontSize: 10 }}
                    />
                    <YAxis
                      type="number"
                      reversed
                      allowDataOverflow
                      domain={yDomain}
                      tickFormatter={(value: number) => formatLapPace(value)}
                      tick={{ fill: "var(--muted)", fontSize: 10 }}
                      width={48}
                    />
                    <Tooltip
                      labelFormatter={(value) =>
                        `Tempo: ${duration(Number(value))}`
                      }
                      formatter={(value) =>
                        Array.isArray(value)
                          ? `${formatLapPace(Number(value[0]))}–${formatLapPace(Number(value[1]))}`
                          : typeof value === "number"
                            ? formatLapPace(value)
                            : "Sem dado"
                      }
                    />
                    <Area
                      dataKey="targetRange"
                      name="Faixa-alvo"
                      type="stepAfter"
                      stroke="#9dbd62"
                      fill="#9dbd62"
                      fillOpacity={0.2}
                      isAnimationActive={false}
                      connectNulls={false}
                    />
                    <Line
                      dataKey="paceSPerKm"
                      name="Ritmo"
                      type={
                        derived.timelineBasis === "lap-averages"
                          ? "stepAfter"
                          : "linear"
                      }
                      stroke="#60a5fa"
                      strokeWidth={2}
                      dot={false}
                      isAnimationActive={false}
                      connectNulls={false}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <p className="awa-empty">
                Não tem intervalos suficientes para exibir a comparação em
                gráfico.
              </p>
            )}
          </section>
          <LapTable
            laps={laps}
            selectedLap={selectedLap}
            onSelect={selectLap}
            draft={draft}
            onDraft={setDraft}
            onApply={validateDraft}
          />
        </>
      ) : (
        <>
          {derived.lapOrigin === "chronological" ? (
            <>
              <section className="awa-card awa-cut">
                <label htmlFor={warmupId}>Aquecimento até</label>
                <select
                  id={warmupId}
                  value={warmupCount}
                  onChange={(event) =>
                    setWarmupCount(Number(event.target.value))
                  }
                >
                  {Array.from(
                    { length: activity.laps.length + 1 },
                    (_, count) => (
                      <option key={count} value={count}>
                        {count === 0
                          ? "0 · Sem aquecimento"
                          : `${count} · Parcial ${activity.laps[count - 1]?.index ?? count}`}
                      </option>
                    ),
                  )}
                </select>
                <span>Corte sugerido, não confirmado pelo Garmin.</span>
              </section>
              <LapSection
                title="Aquecimento"
                section={derived.warmup}
                selectedLap={selectedLap}
                onSelect={selectLap}
                draft={draft}
                onDraft={setDraft}
                onApply={validateDraft}
              />
            </>
          ) : (
            <p className="awa-empty">
              Sem sequência cronológica confiável; não é possível separar um
              aquecimento.
            </p>
          )}
          <LapSection
            title="Restante do treino"
            section={derived.remainder}
            selectedLap={selectedLap}
            onSelect={selectLap}
            draft={draft}
            onDraft={setDraft}
            onApply={validateDraft}
          />
        </>
      )}
    </section>
  );
}

function LapSection(
  props: Omit<React.ComponentProps<typeof LapTable>, "laps"> & {
    title: string;
    section: LapSectionData;
  },
) {
  const { title, section, ...tableProps } = props;
  const coverage =
    section.heartRateCoverage == null
      ? "—"
      : `${Math.round(section.heartRateCoverage * 100)}%`;
  return (
    <section className="awa-card">
      <div className="awa-section-head">
        <h3>{title}</h3>
        <span>{section.laps.length} parciais</span>
      </div>
      <div className="awa-lap-summary" aria-label={`Resumo: ${title}`}>
        <div>
          <span>Distância</span>
          <strong>
            {section.distanceM == null
              ? "—"
              : `${(section.distanceM / 1000).toFixed(2)} km`}
          </strong>
        </div>
        <div>
          <span>Duração</span>
          <strong>{duration(section.durationS)}</strong>
        </div>
        <div>
          <span>Ritmo médio</span>
          <strong>{pace(section.paceSPerKm)}</strong>
        </div>
        <div>
          <span>FC média</span>
          <strong>
            {section.averageHR == null
              ? "—"
              : `${Math.round(section.averageHR)} bpm`}
          </strong>
        </div>
        <div>
          <span>Cobertura FC</span>
          <strong>{coverage}</strong>
        </div>
      </div>
      {section.heartRateCoverage != null && section.heartRateCoverage < 1 && (
        <p className="awa-empty">
          A cobertura de FC é parcial; a média considera apenas parciais com FC
          válida.
        </p>
      )}
      <LapTable laps={section.laps} {...tableProps} />
    </section>
  );
}
