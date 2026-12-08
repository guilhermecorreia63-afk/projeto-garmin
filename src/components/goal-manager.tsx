"use client";
import { useEffect, useState } from "react";
import {
  Archive,
  CalendarDays,
  Flag,
  Plus,
  Save,
  Target,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import type { AthleteProfile } from "@/lib/management-types";
import type { GoalProgress, GoalType } from "@/lib/goals";
import GoalProgressChart from "./goal-progress-chart";
import { dayKey } from "@/lib/dates";
type Draft = {
  title: string;
  goalType: GoalType;
  startDate: string;
  endDate: string;
  targetDistanceKm: string;
  targetSessionsPerWeek: string;
  raceName: string;
  raceDate: string;
  raceDistanceKm: string;
  pace: string;
};
const empty = (today: string): Draft => ({
  title: "",
  goalType: "distance",
  startDate: today,
  endDate: today,
  targetDistanceKm: "200",
  targetSessionsPerWeek: "4",
  raceName: "",
  raceDate: "",
  raceDistanceKm: "",
  pace: "",
});
const toPace = (value: string) => {
  if (!value) return null;
  const match = /^(\d{1,2}):([0-5]\d)$/.exec(value);
  return match ? Number(match[1]) * 60 + Number(match[2]) : NaN;
};
const paceLabel = (value: number | null) =>
  value === null
    ? "—"
    : `${Math.floor(value / 60)}:${String(Math.round(value % 60)).padStart(2, "0")}`;
const statuses: Record<GoalProgress["status"], string> = {
  upcoming: "Ainda não começou",
  ahead: "Adiantado",
  "on-track": "No ritmo",
  behind: "Saldo a recuperar",
  complete: "Concluída",
  expired: "Período encerrado",
};
export default function GoalManager({
  fixedAthleteId,
  readOnly = false,
}: { fixedAthleteId?: string; readOnly?: boolean } = {}) {
  const [athletes, setAthletes] = useState<AthleteProfile[]>([]),
    [athleteId, setAthleteId] = useState(""),
    [goals, setGoals] = useState<GoalProgress[]>([]),
    [selected, setSelected] = useState(""),
    [leaderboards, setLeaderboards] = useState<any[]>([]),
    [selectedLeaderboard, setSelectedLeaderboard] = useState(""),
    [draft, setDraft] = useState<Draft>(() => empty(dayKey(new Date()))),
    [editing, setEditing] = useState(false),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [formOpen, setFormOpen] = useState(false);
  const profile = athletes.find((a) => a.id === athleteId);
  const active = goals.filter((g) => g.goal.status === "active");
  async function api(url: string, method = "GET", body?: unknown) {
    const r = await fetch(url, {
      method,
      headers: body === undefined ? {} : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
    });
    const data = await r.json().catch(() => null);
    if (!r.ok) throw Error(data?.error || "Não foi possível atualizar metas.");
    return data;
  }
  async function refresh() {
    if (!athleteId) return;
    const response = await api(
      `/api/athletes/${encodeURIComponent(athleteId)}/goals`,
    );
    setGoals(response.goals);
  }
  async function refreshLeaderboard() {
    if (fixedAthleteId || readOnly) return;
    const response = await api("/api/goals/leaderboard");
    const rows = response.leaderboard || [];
    setLeaderboards(rows);
    setSelectedLeaderboard((current) =>
      rows.some((row: any) => row.id === current) ? current : rows[0]?.id || "",
    );
  }
  useEffect(() => {
    let alive = true;
    fetch("/api/athletes", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (alive) {
          const all = d.athletes || [];
          const people = fixedAthleteId
            ? all.filter((p: AthleteProfile) => p.id === fixedAthleteId)
            : all.filter((p: AthleteProfile) => !p.demo);
          setAthletes(people);
          setAthleteId(
            fixedAthleteId &&
              people.some((p: AthleteProfile) => p.id === fixedAthleteId)
              ? fixedAthleteId
              : (people[0]?.id ?? ""),
          );
        }
      })
      .catch(() => setNotice("Não foi possível carregar atletas."));
    return () => {
      alive = false;
    };
  }, [fixedAthleteId]);
  useEffect(() => {
    if (fixedAthleteId || readOnly) return;
    let alive = true;
    refreshLeaderboard()
      .then(() => {})
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [fixedAthleteId, readOnly]);
  useEffect(() => {
    void refresh().catch((e) => setNotice(e.message));
  }, [athleteId]);
  function startEdit(goal: GoalProgress) {
    const g = goal.goal;
    setSelected(g.id);
    setDraft({
      title: g.title,
      goalType: g.goalType,
      startDate: g.startDate,
      endDate: g.endDate,
      targetDistanceKm:
        g.targetDistanceM === null ? "" : String(g.targetDistanceM / 1000),
      targetSessionsPerWeek: String(g.targetSessionsPerWeek),
      raceName: g.raceName ?? "",
      raceDate: g.raceDate ?? "",
      raceDistanceKm:
        g.raceDistanceM === null ? "" : String(g.raceDistanceM / 1000),
      pace: g.targetPaceSPerKm === null ? "" : paceLabel(g.targetPaceSPerKm),
    });
    setEditing(true);
    setFormOpen(true);
  }
  async function save() {
    setBusy(true);
    setNotice("");
    try {
      const pace = toPace(draft.pace);
      if (Number.isNaN(pace)) throw Error("Use pace no formato m:ss por km.");
      const body = {
        title: draft.title,
        goalType: draft.goalType,
        startDate: draft.startDate,
        endDate: draft.endDate,
        targetDistanceKm:
          draft.goalType === "distance" && draft.targetDistanceKm
            ? Number(draft.targetDistanceKm)
            : null,
        targetSessionsPerWeek: Number(draft.targetSessionsPerWeek),
        raceName: draft.goalType === "race" ? draft.raceName : null,
        raceDate:
          draft.goalType === "race" && draft.raceDate ? draft.raceDate : null,
        raceDistanceKm:
          draft.goalType === "race" && draft.raceDistanceKm
            ? Number(draft.raceDistanceKm)
            : null,
        targetPaceSPerKm: draft.goalType === "race" ? pace : null,
      };
      const root = `/api/athletes/${encodeURIComponent(athleteId)}/goals`;
      const result = editing
        ? await api(`${root}/${encodeURIComponent(selected)}`, "PUT", body)
        : await api(root, "POST", body);
      await refresh();
      await refreshLeaderboard();
      setSelected(result.goal?.goal.id ?? selected);
      setNotice(
        editing
          ? "Meta atualizada."
          : "Meta criada e vinculada às corridas já sincronizadas.",
      );
      setEditing(false);
      setFormOpen(false);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Não foi possível salvar.");
    } finally {
      setBusy(false);
    }
  }
  async function archive(id: string) {
    if (
      !window.confirm(
        "Arquivar esta meta? O progresso histórico será preservado.",
      )
    )
      return;
    try {
      await api(
        `/api/athletes/${encodeURIComponent(athleteId)}/goals/${encodeURIComponent(id)}`,
        "DELETE",
      );
      await refresh();
      await refreshLeaderboard();
      setNotice("Meta arquivada.");
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Não foi possível arquivar.");
    }
  }
  function newGoal() {
    setSelected("");
    setDraft(empty(dayKey(new Date())));
    setEditing(false);
    setFormOpen(true);
  }
  return (
    <section className="goal-manager">
      <header className="goal-manager-head">
        <div>
          <span>OBJETIVOS E DESAFIOS</span>
          <h2>Metas do atleta</h2>
          <p>
            Progresso calculado automaticamente pelas corridas sincronizadas e
            deduplicadas.
          </p>
        </div>
        <div className="goal-manager-controls">
          {!fixedAthleteId && (
            <select
              aria-label="Atleta das metas"
              value={athleteId}
              onChange={(e) => setAthleteId(e.target.value)}
            >
              {athletes.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          )}
          {!readOnly && (
            <Button onClick={newGoal}>
              <Plus size={15} />
              Criar meta
            </Button>
          )}
        </div>
      </header>
      {notice && (
        <p role="status" className="goal-notice">
          {notice}
          <button aria-label="Fechar aviso" onClick={() => setNotice("")}>
            ×
          </button>
        </p>
      )}
      {formOpen && (
        <form
          className="goal-form"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <div className="goal-form-head">
            <div>
              <span>{editing ? "EDITAR DESAFIO" : "NOVA META"}</span>
              <h3>
                {editing
                  ? "Atualize o objetivo"
                  : "Defina um desafio sustentável"}
              </h3>
            </div>
            <button
              type="button"
              aria-label="Fechar formulário"
              onClick={() => setFormOpen(false)}
            >
              <X size={18} />
            </button>
          </div>
          <div className="goal-form-grid">
            <label>
              Nome
              <input
                required
                minLength={3}
                maxLength={100}
                value={draft.title}
                onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                placeholder="Ex.: Desafio 200 km"
              />
            </label>
            <label>
              Tipo
              <select
                value={draft.goalType}
                onChange={(e) =>
                  setDraft({ ...draft, goalType: e.target.value as GoalType })
                }
              >
                <option value="distance">Distância acumulada</option>
                <option value="frequency">Frequência de treinos</option>
                <option value="race">Corrida em vista</option>
              </select>
            </label>
            <label>
              Início
              <input
                type="date"
                required
                value={draft.startDate}
                onChange={(e) =>
                  setDraft({ ...draft, startDate: e.target.value })
                }
              />
            </label>
            <label>
              Final do período
              <input
                type="date"
                required
                value={draft.endDate}
                onChange={(e) =>
                  setDraft({ ...draft, endDate: e.target.value })
                }
              />
            </label>
            {draft.goalType === "distance" && (
              <label>
                Meta em km
                <input
                  type="number"
                  required
                  min="0.1"
                  max="5000"
                  step="0.1"
                  value={draft.targetDistanceKm}
                  onChange={(e) =>
                    setDraft({ ...draft, targetDistanceKm: e.target.value })
                  }
                />
              </label>
            )}
            <label>
              Treinos de corrida por semana
              <input
                type="number"
                min="1"
                max="14"
                step="1"
                required
                value={draft.targetSessionsPerWeek}
                onChange={(e) =>
                  setDraft({ ...draft, targetSessionsPerWeek: e.target.value })
                }
              />
              <small>Padrão: 4. Usado para calcular sessões previstas.</small>
            </label>
            {draft.goalType === "race" && (
              <>
                <label>
                  Nome da prova
                  <input
                    required
                    maxLength={120}
                    value={draft.raceName}
                    onChange={(e) =>
                      setDraft({ ...draft, raceName: e.target.value })
                    }
                    placeholder="Ex.: Meia Maratona de São Paulo"
                  />
                </label>
                <label>
                  Data da prova
                  <input
                    type="date"
                    required
                    min={draft.startDate}
                    max={draft.endDate}
                    value={draft.raceDate}
                    onChange={(e) =>
                      setDraft({ ...draft, raceDate: e.target.value })
                    }
                  />
                </label>
                <label>
                  Distância da prova (km)
                  <input
                    type="number"
                    min="0.1"
                    max="500"
                    step="0.1"
                    value={draft.raceDistanceKm}
                    onChange={(e) =>
                      setDraft({ ...draft, raceDistanceKm: e.target.value })
                    }
                  />
                </label>
                <label>
                  Pace-alvo opcional (m:ss/km)
                  <input
                    inputMode="numeric"
                    placeholder="5:30"
                    value={draft.pace}
                    onChange={(e) =>
                      setDraft({ ...draft, pace: e.target.value })
                    }
                  />
                </label>
              </>
            )}
          </div>
          <div className="goal-form-footer">
            <p>
              O progresso vem dos treinos de corrida do atleta, sem lançamentos
              manuais. Evite compensar semanas leves com aumentos abruptos.
            </p>
            <Button type="submit" disabled={busy}>
              <Save size={15} />
              {busy
                ? "Salvando…"
                : editing
                  ? "Salvar alterações"
                  : "Criar desafio"}
            </Button>
          </div>
        </form>
      )}
      {!active.length ? (
        <div className="goal-empty">
          <Target size={22} />
          <strong>Ainda sem metas ativas</strong>
          <span>
            Crie um desafio de distância, frequência ou uma prova em vista.
          </span>
        </div>
      ) : (
        <div className="goal-cards">
          {active.map((progress) => (
            <article className="goal-card" key={progress.goal.id}>
              <header>
                <div>
                  <span className="goal-type">
                    <Flag size={13} />
                    {progress.goal.goalType === "distance"
                      ? "Distância"
                      : progress.goal.goalType === "frequency"
                        ? "Frequência"
                        : "Corrida em vista"}
                  </span>
                  <h3>{progress.goal.title}</h3>
                </div>
                <span className={`goal-status ${progress.status}`}>
                  {statuses[progress.status]}
                </span>
              </header>
              <div className="goal-card-period">
                <CalendarDays size={14} />
                {new Date(
                  `${progress.goal.startDate}T12:00:00Z`,
                ).toLocaleDateString("pt-BR", {
                  day: "numeric",
                  month: "short",
                  timeZone: "UTC",
                })}{" "}
                –{" "}
                {new Date(
                  `${progress.goal.endDate}T12:00:00Z`,
                ).toLocaleDateString("pt-BR", {
                  day: "numeric",
                  month: "short",
                  year: "numeric",
                  timeZone: "UTC",
                })}
              </div>
              {progress.goal.goalType === "race" && (
                <div className="goal-race-countdown">
                  {progress.raceDays !== null && progress.raceDays >= 0 ? (
                    <>
                      <strong>Faltam {progress.raceDays} dias</strong> para{" "}
                      {progress.goal.raceName}
                    </>
                  ) : (
                    <strong>{progress.goal.raceName}</strong>
                  )}
                  {progress.goal.raceDistanceM !== null && (
                    <span>
                      {(progress.goal.raceDistanceM / 1000).toFixed(1)} km
                    </span>
                  )}
                </div>
              )}
              <div className="goal-stats">
                <div>
                  <small>Corrida acumulada</small>
                  <strong>
                    {(progress.actualDistanceM / 1000).toFixed(1)} km
                    {progress.goal.goalType === "distance" &&
                    progress.goal.targetDistanceM !== null ? (
                      <i>
                        {" "}
                        / {(progress.goal.targetDistanceM / 1000).toFixed(0)} km
                      </i>
                    ) : (
                      ""
                    )}
                  </strong>
                </div>
                <div>
                  <small>Sessões de corrida</small>
                  <strong>
                    {progress.actualSessions}
                    <i> / {progress.targetSessions} previstas</i>
                  </strong>
                </div>
                <div>
                  <small>Restantes no período</small>
                  <strong>{progress.remainingSessions}</strong>
                </div>
                {progress.requiredMPerRemainingSession !== null && (
                  <div>
                    <small>Média para distância restante</small>
                    <strong>
                      {(progress.requiredMPerRemainingSession / 1000).toFixed(
                        1,
                      )}{" "}
                      km<i> / sessão</i>
                    </strong>
                  </div>
                )}
                {progress.recentAveragePaceSPerKm !== null &&
                  progress.goal.targetPaceSPerKm !== null && (
                    <div>
                      <small>Pace médio recente / alvo</small>
                      <strong>
                        {paceLabel(progress.recentAveragePaceSPerKm)} /{" "}
                        {paceLabel(progress.goal.targetPaceSPerKm)}
                        <i> min/km</i>
                      </strong>
                    </div>
                  )}
              </div>
              <div
                className="goal-progress-track"
                role="progressbar"
                aria-label={`Progresso da meta ${progress.goal.title}`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.min(
                  100,
                  Math.max(0, progress.progressPercent),
                )}
              >
                <i
                  style={{
                    width: `${Math.min(100, Math.max(0, progress.progressPercent))}%`,
                  }}
                />
              </div>
              <small className="goal-progress-caption">
                {progress.progressPercent.toFixed(0)}% do objetivo
              </small>
              <GoalProgressChart progress={progress} />
              <p className="goal-guidance">{progress.guidance}</p>
              {progress.seasonalNote && (
                <p className="goal-seasonal">{progress.seasonalNote}</p>
              )}
              <footer>
                <span>
                  {progress.goal.goalType === "distance" &&
                  progress.expectedDistanceM !== null
                    ? `${(progress.expectedDistanceM / 1000).toFixed(1)} km esperados até hoje`
                    : progress.goal.goalType === "race" &&
                        progress.raceDays !== null &&
                        progress.raceDays >= 0
                      ? "Prova no calendário"
                      : `${progress.expectedSessions.toFixed(1)} sessões esperadas até hoje`}
                </span>
                {!readOnly && (
                  <div>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => startEdit(progress)}
                    >
                      Editar
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void archive(progress.goal.id)}
                    >
                      <Archive size={13} />
                      Arquivar
                    </Button>
                  </div>
                )}
              </footer>
            </article>
          ))}
        </div>
      )}
      {!fixedAthleteId && !readOnly && (
        <section className="goal-leaderboard">
          <header>
            <div>
              <span>ACOMPANHAMENTO DA EQUIPE</span>
              <h3>Ranking do desafio</h3>
              <p>
                Compara somente atletas com o mesmo desafio e período, usando as
                corridas sincronizadas.
              </p>
            </div>
            {leaderboards.length > 0 && (
              <select
                aria-label="Desafio do ranking"
                value={selectedLeaderboard}
                onChange={(e) => setSelectedLeaderboard(e.target.value)}
              >
                {leaderboards.map((group) => (
                  <option key={group.id} value={group.id}>
                    {group.title} · {group.entries.length} aluno(s)
                  </option>
                ))}
              </select>
            )}
          </header>
          {(() => {
            const group = leaderboards.find(
              (item) => item.id === selectedLeaderboard,
            );
            if (!group)
              return (
                <p className="goal-ranking-empty">
                  Cadastre o mesmo desafio para mais atletas para comparar a
                  evolução da equipe.
                </p>
              );
            return (
              <div className="goal-ranking-table-wrap">
                <table className="goal-ranking-table">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Atleta</th>
                      <th>Realizado</th>
                      <th>Progresso</th>
                      <th>Situação</th>
                    </tr>
                  </thead>
                  <tbody>
                    {group.entries.map((entry: any, index: number) => (
                      <tr key={entry.athleteId}>
                        <td>{index + 1}</td>
                        <td>{entry.athleteName}</td>
                        <td>
                          {group.goalType === "distance"
                            ? `${(entry.actualDistanceM / 1000).toFixed(1)} / ${(group.targetDistanceM / 1000).toFixed(0)} km`
                            : `${entry.actualSessions} / ${entry.targetValue} sessões`}
                        </td>
                        <td>
                          <span className="goal-ranking-progress">
                            <i
                              style={{
                                width: `${Math.min(100, Math.max(0, entry.progressPercent))}%`,
                              }}
                            />
                          </span>
                          {entry.progressPercent.toFixed(0)}%
                        </td>
                        <td>
                          {statuses[entry.status as GoalProgress["status"]]}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          })()}
        </section>
      )}
      {goals.some((g) => g.goal.status === "archived") && (
        <details className="goal-archive">
          <summary>
            Metas arquivadas (
            {goals.filter((g) => g.goal.status === "archived").length})
          </summary>
          {goals
            .filter((g) => g.goal.status === "archived")
            .map((g) => (
              <p key={g.goal.id}>
                {g.goal.title} · {(g.actualDistanceM / 1000).toFixed(1)} km ·{" "}
                {g.actualSessions} treinos
              </p>
            ))}
        </details>
      )}
    </section>
  );
}
