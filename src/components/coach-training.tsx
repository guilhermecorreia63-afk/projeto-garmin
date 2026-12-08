"use client";
import { useEffect, useState } from "react";
import {
  Activity,
  Check,
  Copy,
  ExternalLink,
  Link2,
  MessageCircle,
  Plus,
  RefreshCw,
  Save,
  Trash2,
} from "lucide-react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Button } from "@/components/ui/button";
import { SessionAnalysisChart } from "./session-analysis-chart";
import type { AthleteProfile } from "@/lib/management-types";
import type { SessionAnalysis } from "@/lib/session-analysis";
import { analyzePostWorkout } from "@/lib/session-analysis";
import WorkoutAnalysisLoader from "./workout-analysis-loader";
type Block = {
  position: number;
  type:
    "warmup" | "work" | "recovery" | "cooldown" | "steady" | "rest" | "other";
  targetDistanceM: number | null;
  targetDurationS: number | null;
  targetPaceMinSPerKm: number | null;
  targetPaceMaxSPerKm: number | null;
  label: string;
};
type Activity = {
  id: string;
  name: string;
  sport: string;
  startedAt: string;
  distanceM: number;
  elapsedS: number;
  movingS: number | null;
  pauseCount: number | null;
  pausedS: number | null;
  elevationGainM: number | null;
  averageHR: number | null;
  maxHR: number | null;
  cadence: number | null;
  strideLength: number | null;
  averagePower: number | null;
  sources: { provider: string; id: string }[];
  laps: {
    id: string;
    index: number;
    distanceM: number | null;
    elapsedS: number | null;
    movingS: number | null;
    pausedS: number | null;
    elevationGainM: number | null;
    averageHR: number | null;
    maxHR: number | null;
    cadence: number | null;
    averagePower: number | null;
    startedAt: string | null;
  }[];
};
type ProviderStatus = {
  provider: string;
  connected: boolean;
  status: string;
  updatedAt: string;
};
type Session = {
  id: string;
  date: string;
  modality: string;
  title: string;
  blocks: Block[];
};
const newBlock = (position: number): Block => ({
  position,
  type: "work",
  targetDistanceM: 1000,
  targetDurationS: null,
  targetPaceMinSPerKm: null,
  targetPaceMaxSPerKm: null,
  label: position === 1 ? "Série principal" : "Bloco " + position,
});
const sec = (value: string) => {
  const [m, s] = value.split(":").map(Number);
  return Number.isFinite(m) && Number.isFinite(s) ? m * 60 + s : null;
};
const pace = (value: number | null) =>
  value == null
    ? ""
    : `${Math.floor(value / 60)}:${String(value % 60).padStart(2, "0")}`;
export default function CoachTrainingConsole() {
  const [profiles, setProfiles] = useState<AthleteProfile[]>([]),
    [athleteId, setAthleteId] = useState(""),
    [activities, setActivities] = useState<Activity[]>([]),
    [providers, setProviders] = useState<ProviderStatus[]>([]),
    [sessions, setSessions] = useState<Session[]>([]),
    [links, setLinks] = useState<any[]>([]),
    [messages, setMessages] = useState<any[]>([]),
    [blocks, setBlocks] = useState<Block[]>([newBlock(1)]),
    [date, setDate] = useState(new Date().toISOString().slice(0, 10)),
    [modality, setModality] = useState("Corrida"),
    [title, setTitle] = useState(""),
    [analysis, setAnalysis] = useState<SessionAnalysis | null>(null),
    [sessionId, setSessionId] = useState(""),
    [activityId, setActivityId] = useState(""),
    [postActivityId, setPostActivityId] = useState(""),
    [newLink, setNewLink] = useState(""),
    [accessCode, setAccessCode] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({}),
    [selectedMessages, setSelectedMessages] = useState<string[]>([]);
  const profile = profiles.find((p) => p.id === athleteId);
  async function api(path: string, method = "GET", body?: unknown) {
    const r = await fetch(path, {
      method,
      headers: body === undefined ? {} : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
    });
    const data = await r.json().catch(() => null);
    if (!r.ok) throw Error(data?.error || "Operação não concluída.");
    return data;
  }
  async function refresh() {
    if (!athleteId) return;
    const root = `/api/athletes/${encodeURIComponent(athleteId)}`;
    const [a, s, l, m] = await Promise.all([
      api(`${root}/activities`),
      api(`${root}/training-sessions`),
      api(`${root}/access-links`),
      api(`${root}/messages`),
    ]);
    setActivities(a.activities);
    setProviders(a.providers ?? []);
    setSessions(s.sessions);
    setLinks(l.links);
    setMessages(m.messages);
  }
  useEffect(() => {
    let active = true;
    fetch("/api/athletes", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (active) {
          const rows = (d.athletes || []).filter(
            (a: AthleteProfile) => !a.demo,
          );
          setProfiles(rows);
          setAthleteId(rows[0]?.id || "");
        }
      })
      .catch(() => setNotice("Não foi possível carregar a equipe."));
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (athleteId) void refresh().catch((e) => setNotice(e.message));
  }, [athleteId]);
  async function sync(provider: "garmin" | "strava") {
    setBusy(true);
    setNotice("");
    try {
      const result = await api(
        `/api/athletes/${encodeURIComponent(athleteId)}/sync`,
        provider === "garmin" ? "POST" : "PUT",
      );
      setNotice(
        `Sincronização ${provider === "garmin" ? "Garmin" : "Strava"} concluída: ${result.activities ?? result.imported} atividades, ${result.merged ?? result.lapsImported ?? 0} espelhadas/parciais.`,
      );
      await refresh();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Falha na sincronização.");
    } finally {
      setBusy(false);
    }
  }
  async function saveSession() {
    setBusy(true);
    try {
      await api(
        `/api/athletes/${encodeURIComponent(athleteId)}/training-sessions`,
        "POST",
        { date, modality, title, blocks },
      );
      setNotice("Treino e blocos programados.");
      await refresh();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Falha ao salvar sessão.");
    } finally {
      setBusy(false);
    }
  }
  async function compare(id: string, activity: string) {
    try {
      await api(
        `/api/athletes/${encodeURIComponent(athleteId)}/training-sessions/${id}/comparison`,
        "POST",
        { sessionId: id, activityId: activity },
      );
      setSessionId(id);
      setActivityId(activity);
      const result = await api(
        `/api/athletes/${encodeURIComponent(athleteId)}/training-sessions/${id}/comparison`,
      );
      setAnalysis(result.analysis);
      setNotice(
        result.analysis
          ? "Comparação por bloco carregada."
          : "Atividade associada; sem parciais disponíveis para o gráfico.",
      );
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Não foi possível comparar.");
    }
  }
  async function createLink() {
    try {
      const result = await api(
        `/api/athletes/${encodeURIComponent(athleteId)}/access-links`,
        "POST",
        {
          days: 30,
          scopes: ["profile", "activities", "health", "goals", "messages"],
        },
      );
      setNewLink(result.url);
      setAccessCode(result.accessCode);
      await refresh();
      setNotice(
        "Link geral e código individual criados. O código só será mostrado agora.",
      );
    } catch (e) {
      setNotice(
        e instanceof Error ? e.message : "Não foi possível criar o link.",
      );
    }
  }
  async function createDraft(activity?: string) {
    try {
      await api(
        `/api/athletes/${encodeURIComponent(athleteId)}/messages`,
        "POST",
        activity ? { activityId: activity } : {},
      );
      await refresh();
      setNotice("Rascunho criado para revisão.");
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Falha ao criar rascunho.");
    }
  }
  async function revokeLink(id: string) {
    try {
      await api(
        `/api/athletes/${encodeURIComponent(athleteId)}/access-links`,
        "DELETE",
        { id },
      );
      await refresh();
      setNotice("Acesso revogado.");
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Falha ao revogar.");
    }
  }
  async function messageAction(message: any, action: string) {
    try {
      if (action === "edit")
        await api(
          `/api/athletes/${encodeURIComponent(athleteId)}/messages`,
          "PATCH",
          {
            action,
            messageId: message.id,
            body: noteDrafts[message.id] || message.body,
          },
        );
      if (action === "approve")
        await api(
          `/api/athletes/${encodeURIComponent(athleteId)}/messages`,
          "PATCH",
          { action, messageIds: [message.id], approvedBy: "treinador-local" },
        );
      if (action === "open") {
        const result = await api(
          `/api/athletes/${encodeURIComponent(athleteId)}/messages`,
          "PATCH",
          { action, messageId: message.id },
        );
        window.open(result.url, "_blank", "noopener,noreferrer");
      }
      await refresh();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Falha na fila.");
    }
  }
  async function approveSelected() {
    try {
      await api(
        `/api/athletes/${encodeURIComponent(athleteId)}/messages`,
        "PATCH",
        {
          action: "approve",
          messageIds: selectedMessages,
          approvedBy: "treinador-local",
        },
      );
      setSelectedMessages([]);
      await refresh();
      setNotice(
        "Rascunhos selecionados aprovados. Abra cada conversa individualmente no WhatsApp.",
      );
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Falha ao aprovar mensagens.");
    }
  }
  if (!profiles.length)
    return (
      <section className="coach-console">
        <p>{notice || "Carregando atletas reais…"}</p>
      </section>
    );
  return (
    <section className="coach-console">
      <header className="coach-console-head">
        <div>
          <span>ANÁLISE E COMUNICAÇÃO</span>
          <h2>Treinos programados e pós-treino</h2>
          <p>
            Associe os laps às prescrições, revise mensagens e compartilhe a
            visão do atleta.
          </p>
        </div>
        <select
          aria-label="Atleta da sessão"
          value={athleteId}
          onChange={(e) => setAthleteId(e.target.value)}
        >
          {profiles.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </header>
      {notice && (
        <p className="coach-console-notice" role="status">
          {notice}
          <button onClick={() => setNotice("")} aria-label="Fechar aviso">
            ×
          </button>
        </p>
      )}
      <div className="coach-provider-actions">
        <Button
          variant="outline"
          disabled={busy || !profile?.connected}
          onClick={() => void sync("garmin")}
        >
          <RefreshCw size={15} />
          {busy ? "Sincronizando…" : "Sincronizar Garmin"}
        </Button>
        <Button
          variant="outline"
          disabled={
            busy ||
            providers.some((p) => p.provider === "strava" && p.connected)
          }
          onClick={() =>
            window.location.assign(
              `/api/providers/strava/connect?athleteId=${encodeURIComponent(athleteId)}`,
            )
          }
        >
          <Activity size={15} />
          {providers.some((p) => p.provider === "strava" && p.connected)
            ? "Strava conectado"
            : "Conectar Strava"}
        </Button>
        <Button
          variant="outline"
          disabled={
            busy ||
            !providers.some((p) => p.provider === "strava" && p.connected)
          }
          onClick={() => void sync("strava")}
        >
          <RefreshCw size={15} />
          Importar Strava
        </Button>
        {providers.some((p) => p.provider === "strava" && p.connected) && (
          <Button
            variant="outline"
            disabled={busy}
            onClick={async () => {
              try {
                await api(
                  `/api/athletes/${encodeURIComponent(athleteId)}/sync`,
                  "DELETE",
                );
                await refresh();
                setNotice(
                  "Conexão Strava revogada; tokens removidos do banco.",
                );
              } catch (e) {
                setNotice(
                  e instanceof Error
                    ? e.message
                    : "Falha ao desconectar Strava.",
                );
              }
            }}
          >
            Desconectar Strava
          </Button>
        )}
        <Button onClick={() => void createLink()}>
          <Link2 size={15} />
          Criar link do atleta
        </Button>
      </div>
      {newLink && (
        <div className="coach-share-link">
          <strong>Link geral do atleta · reutilizável</strong>
          <input
            readOnly
            value={newLink}
            onFocus={(e) => e.currentTarget.select()}
            aria-label="Link privado do atleta"
          />
          <Button
            size="sm"
            onClick={() => void navigator.clipboard.writeText(newLink)}
          >
            <Copy size={14} />
            Copiar
          </Button>
          <label className="coach-share-code">
            <span>Código pessoal de {profile?.name} · exibido uma vez</span>
            <input
              readOnly
              type="password"
              value={accessCode}
              aria-label="Código individual do atleta"
              onFocus={(e) => e.currentTarget.select()}
            />
            <Button
              size="sm"
              variant="outline"
              onClick={() => void navigator.clipboard.writeText(accessCode)}
            >
              <Copy size={14} />
              Copiar código
            </Button>
          </label>
          <small>
            O endereço /atleta é o mesmo para todos. Cada aluno informa seu
            código individual; a sessão limita os dados ao perfil e escopos
            autorizados dele.
          </small>
          <Button size="sm" variant="outline" onClick={() => setNewLink("")}>
            Ocultar
          </Button>
        </div>
      )}
      <details className="coach-advanced-prescription">
        <summary>Prescrição manual por blocos (opcional)</summary>
        <div className="coach-console-grid">
          <section className="coach-console-card">
            <span className="coach-console-eyebrow">PRESCRIÇÃO</span>
            <h3>Montar treino por blocos</h3>
            <div className="coach-session-fields">
              <label>
                Data
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                />
              </label>
              <label>
                Modalidade
                <select
                  value={modality}
                  onChange={(e) => setModality(e.target.value)}
                >
                  <option>Corrida</option>
                  <option>Longão</option>
                  <option>Ciclismo</option>
                  <option>Natação</option>
                  <option>Força</option>
                  <option>Descanso</option>
                </select>
              </label>
              <label className="coach-session-title">
                Título
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Intervalado 6 × 1 km"
                />
              </label>
            </div>
            <div className="coach-block-list">
              {blocks.map((b, i) => (
                <article className="coach-block-row" key={i}>
                  <label>
                    Bloco
                    <select
                      value={b.type}
                      onChange={(e) =>
                        setBlocks((rows) =>
                          rows.map((x, j) =>
                            j === i
                              ? { ...x, type: e.target.value as Block["type"] }
                              : x,
                          ),
                        )
                      }
                    >
                      <option value="warmup">Aquecimento</option>
                      <option value="work">Série principal / tiro</option>
                      <option value="recovery">Recuperação</option>
                      <option value="steady">Ritmo constante</option>
                      <option value="cooldown">Desaquecimento</option>
                      <option value="rest">Descanso</option>
                      <option value="other">Outro</option>
                    </select>
                  </label>
                  <label>
                    Descrição
                    <input
                      value={b.label}
                      onChange={(e) =>
                        setBlocks((rows) =>
                          rows.map((x, j) =>
                            j === i ? { ...x, label: e.target.value } : x,
                          ),
                        )
                      }
                    />
                  </label>
                  <label>
                    Distância m
                    <input
                      type="number"
                      min="0"
                      value={b.targetDistanceM ?? ""}
                      onChange={(e) =>
                        setBlocks((rows) =>
                          rows.map((x, j) =>
                            j === i
                              ? {
                                  ...x,
                                  targetDistanceM: e.target.value
                                    ? Number(e.target.value)
                                    : null,
                                }
                              : x,
                          ),
                        )
                      }
                    />
                  </label>
                  <label>
                    Tempo s
                    <input
                      type="number"
                      min="0"
                      value={b.targetDurationS ?? ""}
                      onChange={(e) =>
                        setBlocks((rows) =>
                          rows.map((x, j) =>
                            j === i
                              ? {
                                  ...x,
                                  targetDurationS: e.target.value
                                    ? Number(e.target.value)
                                    : null,
                                }
                              : x,
                          ),
                        )
                      }
                    />
                  </label>
                  <label>
                    Pace mín. /km
                    <input
                      placeholder="5:00"
                      value={pace(b.targetPaceMinSPerKm)}
                      onChange={(e) =>
                        setBlocks((rows) =>
                          rows.map((x, j) =>
                            j === i
                              ? {
                                  ...x,
                                  targetPaceMinSPerKm: sec(e.target.value),
                                }
                              : x,
                          ),
                        )
                      }
                    />
                  </label>
                  <label>
                    Pace máx. /km
                    <input
                      placeholder="5:30"
                      value={pace(b.targetPaceMaxSPerKm)}
                      onChange={(e) =>
                        setBlocks((rows) =>
                          rows.map((x, j) =>
                            j === i
                              ? {
                                  ...x,
                                  targetPaceMaxSPerKm: sec(e.target.value),
                                }
                              : x,
                          ),
                        )
                      }
                    />
                  </label>
                  <button
                    aria-label={`Remover bloco ${i + 1}`}
                    onClick={() =>
                      setBlocks((rows) =>
                        rows
                          .filter((_, j) => j !== i)
                          .map((x, j) => ({ ...x, position: j + 1 })),
                      )
                    }
                  >
                    <Trash2 size={14} />
                  </button>
                </article>
              ))}
            </div>
            <div className="coach-session-actions">
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  setBlocks((rows) => [...rows, newBlock(rows.length + 1)])
                }
              >
                <Plus size={14} />
                Adicionar bloco
              </Button>
              <Button
                size="sm"
                disabled={busy || !blocks.length}
                onClick={() => void saveSession()}
              >
                <Save size={14} />
                Salvar sessão
              </Button>
            </div>
          </section>
          <section className="coach-console-card">
            <span className="coach-console-eyebrow">SESSÕES AGENDADAS</span>
            <h3>Programado vs. executado</h3>
            {sessions.length ? (
              sessions.map((s) => (
                <article className="coach-scheduled-session" key={s.id}>
                  <div>
                    <strong>{s.title || s.modality}</strong>
                    <small>
                      {s.date} · {s.blocks.length} blocos
                    </small>
                  </div>
                  <select
                    aria-label={`Atividade para ${s.title || s.modality}`}
                    defaultValue=""
                    onChange={(e) => {
                      if (e.target.value) void compare(s.id, e.target.value);
                    }}
                  >
                    <option value="">Associar atividade…</option>
                    {activities
                      .filter(
                        (a) => !s.date || a.startedAt.slice(0, 10) === s.date,
                      )
                      .concat(
                        activities
                          .filter((a) => a.startedAt.slice(0, 10) !== s.date)
                          .slice(0, 20),
                      )
                      .slice(0, 30)
                      .map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name} ·{" "}
                          {new Date(a.startedAt).toLocaleDateString("pt-BR")} ·{" "}
                          {a.sources.map((x) => x.provider).join("+")}
                        </option>
                      ))}
                  </select>
                  {sessionId === s.id &&
                    activityId ===
                      activities.find((a) => a.id === activityId)?.id &&
                    analysis && (
                      <>
                        <SessionAnalysisChart analysis={analysis} />
                        <p>
                          Dentro da faixa:{" "}
                          {analysis.targetCompliancePercentage === null
                            ? "sem dados"
                            : `${analysis.targetCompliancePercentage.toFixed(0)}% do tempo`}{" "}
                          · {analysis.withinTargetSeconds}s
                        </p>
                        <div className="coach-block-results">
                          {analysis.matched.map((m) => (
                            <span key={m.block.id}>
                              {m.block.label}:{" "}
                              {m.status === "within"
                                ? "dentro"
                                : m.status === "below"
                                  ? "mais rápido"
                                  : m.status === "above"
                                    ? "mais lento"
                                    : m.status === "rest"
                                      ? "descanso"
                                      : "sem dado"}
                            </span>
                          ))}
                        </div>
                      </>
                    )}
                </article>
              ))
            ) : (
              <p>Nenhuma sessão cadastrada ainda.</p>
            )}
          </section>
        </div>
      </details>
      <section className="coach-console-card coach-postworkout">
        <span className="coach-console-eyebrow">LEITURA PÓS-TREINO</span>
        <h3>Análise automática do treino sincronizado</h3>
        <p>
          Selecione uma atividade: os alvos disponíveis e as parciais são lidos
          do banco, sem cadastrar blocos.
        </p>
        <select
          aria-label="Atividade para análise pós-treino"
          value={postActivityId}
          onChange={(e) => setPostActivityId(e.target.value)}
        >
          <option value="">Selecione uma atividade importada</option>
          {activities.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name} · {new Date(a.startedAt).toLocaleDateString("pt-BR")} ·{" "}
              {a.sources.map((s) => s.provider).join("+")}
            </option>
          ))}
        </select>
        {postActivityId && (
          <WorkoutAnalysisLoader
            key={`${athleteId}:${postActivityId}`}
            endpoint={`/api/athletes/${encodeURIComponent(athleteId)}/activities/${encodeURIComponent(postActivityId)}/analysis`}
            refreshEndpoint={
              activities
                .find((a) => a.id === postActivityId)
                ?.sources.some((source) => source.provider === "garmin")
                ? `/api/athletes/${encodeURIComponent(athleteId)}/activities/${encodeURIComponent(postActivityId)}/refresh`
                : undefined
            }
          />
        )}
        {(() => {
          const a = activities.find((x) => x.id === postActivityId);
          if (!a)
            return (
              <p>
                Selecione um treino para consultar distância, movimento, pausas,
                elevação e resposta cardíaca por parcial.
              </p>
            );
          const result = analyzePostWorkout({
            id: a.id,
            kind: a.sport,
            distanceM: a.distanceM,
            elapsedS: a.elapsedS,
            movingS: a.movingS,
            pauseCount: a.pauseCount,
            pausedS: a.pausedS,
            averageHR: a.averageHR,
            maxHR: a.maxHR,
            elevationGainM: a.elevationGainM,
            laps: a.laps.map((l) => ({
              id: l.id,
              index: l.index,
              distanceM: l.distanceM,
              elapsedS: l.elapsedS,
              movingS: l.movingS,
              pausedS: l.pausedS,
              elevationGainM: l.elevationGainM,
              averageHR: l.averageHR,
              maxHR: l.maxHR,
              averageCadence: l.cadence,
              averagePower: l.averagePower,
              startedAt: l.startedAt,
            })),
          });
          const cadence = a.laps
            .map((l) => l.cadence)
            .filter((n): n is number => n !== null);
          const power = a.laps
            .map((l) => l.averagePower)
            .filter((n): n is number => n !== null);
          return (
            <>
              <div className="coach-postworkout-stats">
                <article>
                  <small>DISTÂNCIA</small>
                  <strong>{(result.distanceM! / 1000).toFixed(2)} km</strong>
                </article>
                <article>
                  <small>TEMPO EM MOVIMENTO</small>
                  <strong>
                    {result.movingS == null
                      ? "—"
                      : `${Math.round(result.movingS / 60)} min`}
                  </strong>
                </article>
                <article>
                  <small>TEMPO TOTAL</small>
                  <strong>{Math.round(result.elapsedS! / 60)} min</strong>
                </article>
                <article>
                  <small>PAUSAS</small>
                  <strong>
                    {result.stopCount == null
                      ? "—"
                      : `${result.stopCount} · ${Math.round((result.stoppedTotalS || 0) / 60)} min`}
                  </strong>
                </article>
                <article>
                  <small>SUBIDA ACUMULADA</small>
                  <strong>
                    {result.elevationGainM == null
                      ? "—"
                      : `${Math.round(result.elevationGainM)} m`}
                  </strong>
                </article>
                <article>
                  <small>FC MÉDIA / MÁX.</small>
                  <strong>
                    {result.averageHR == null
                      ? "—"
                      : `${Math.round(result.averageHR)} / ${result.maxHR ?? "—"} bpm`}
                  </strong>
                </article>
                <article>
                  <small>CADÊNCIA MÉDIA DAS PARCIAIS</small>
                  <strong>
                    {cadence.length
                      ? `${(cadence.reduce((n, v) => n + v, 0) / cadence.length).toFixed(0)} passos/min`
                      : "—"}
                  </strong>
                </article>
                <article>
                  <small>POTÊNCIA MÉDIA DAS PARCIAIS</small>
                  <strong>
                    {power.length
                      ? `${(power.reduce((n, v) => n + v, 0) / power.length).toFixed(0)} W`
                      : "—"}
                  </strong>
                </article>
                <article>
                  <small>PASSADA</small>
                  <strong>
                    {a.strideLength == null ? "—" : `${a.strideLength} cm`}
                  </strong>
                </article>
              </div>
              {result.heartRateSeries.some((l) => l.average !== null) && (
                <div
                  className="coach-postworkout-chart"
                  role="img"
                  aria-label="Frequência cardíaca média e máxima por parcial"
                >
                  <ResponsiveContainer width="100%" height={210}>
                    <LineChart data={result.heartRateSeries}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey="lap" tickFormatter={(v) => `P${v}`} />
                      <YAxis unit=" bpm" />
                      <Tooltip />
                      <Line
                        dataKey="average"
                        name="FC média"
                        stroke="#3978ca"
                        connectNulls={false}
                      />
                      <Line
                        dataKey="max"
                        name="FC máxima"
                        stroke="#e07b5d"
                        connectNulls={false}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              )}
              {a.sources.length > 1 && (
                <small>
                  Atividade consolidada de{" "}
                  {a.sources.map((x) => x.provider).join(" + ")}; contada uma
                  única vez.
                </small>
              )}
              {result.stopCount === null && (
                <small>
                  Dados de pausa não fornecidos pela fonte para esta atividade.
                </small>
              )}
            </>
          );
        })()}
      </section>
      <section className="coach-console-card coach-message-section">
        <div className="coach-message-header">
          <div>
            <span className="coach-console-eyebrow">
              COMUNICAÇÃO INDIVIDUAL
            </span>
            <h3>Fila de WhatsApp</h3>
            <p>
              Revise, edite e aprove. Abrir WhatsApp não confirma que uma
              mensagem foi enviada.
            </p>
          </div>
          <div className="coach-message-actions">
            <Button
              size="sm"
              variant="outline"
              onClick={() => void createDraft()}
            >
              <MessageCircle size={14} />
              Novo resumo pós-treino
            </Button>
            {selectedMessages.length > 0 && (
              <Button size="sm" onClick={() => void approveSelected()}>
                <Check size={14} />
                Aprovar selecionadas ({selectedMessages.length})
              </Button>
            )}
          </div>
        </div>
        {messages.map((m) => (
          <article className="coach-message-card" key={m.id}>
            <div>
              {m.status === "draft" && (
                <label className="coach-message-select">
                  <input
                    type="checkbox"
                    checked={selectedMessages.includes(m.id)}
                    onChange={(e) =>
                      setSelectedMessages(
                        e.target.checked
                          ? [...selectedMessages, m.id]
                          : selectedMessages.filter((id) => id !== m.id),
                      )
                    }
                  />
                  Selecionar para aprovação em lote
                </label>
              )}
              <span className={`coach-message-status ${m.status}`}>
                {m.status === "opened"
                  ? "WhatsApp aberto"
                  : m.status === "approved"
                    ? "Aprovada"
                    : m.status === "draft"
                      ? "Rascunho"
                      : m.status}
              </span>
              <small>{new Date(m.createdAt).toLocaleString("pt-BR")}</small>
            </div>
            <textarea
              aria-label={`Texto da mensagem ${m.id}`}
              value={noteDrafts[m.id] ?? m.body}
              onChange={(e) =>
                setNoteDrafts({ ...noteDrafts, [m.id]: e.target.value })
              }
              disabled={m.status !== "draft"}
            />
            <div>
              {m.status === "draft" && (
                <>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void messageAction(m, "edit")}
                  >
                    Salvar revisão
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => void messageAction(m, "approve")}
                  >
                    <Check size={14} />
                    Aprovar
                  </Button>
                </>
              )}
              {m.status === "approved" && (
                <Button size="sm" onClick={() => void messageAction(m, "open")}>
                  <ExternalLink size={14} />
                  Abrir conversa WhatsApp
                </Button>
              )}
            </div>
          </article>
        ))}
        {!messages.length && <p>Nenhuma mensagem aguardando revisão.</p>}
      </section>
      <section className="coach-console-card coach-links-section">
        <span className="coach-console-eyebrow">LINKS PRIVADOS</span>
        <h3>Acesso do atleta</h3>
        {links.map((link) => (
          <article key={link.id}>
            <span>
              Criado {new Date(link.createdAt).toLocaleDateString("pt-BR")} ·
              expira {new Date(link.expiresAt).toLocaleDateString("pt-BR")} ·{" "}
              {link.revokedAt ? "revogado" : "ativo"}
            </span>
            {!link.revokedAt && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => void revokeLink(link.id)}
              >
                Revogar
              </Button>
            )}
          </article>
        ))}
      </section>
    </section>
  );
}
