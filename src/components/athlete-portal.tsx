"use client";
import { useEffect, useState, useTransition } from "react";
import {
  Activity,
  CalendarDays,
  Heart,
  MapPin,
  Timer,
  LogOut,
  ChartNoAxesCombined,
  Flag,
  MessageCircle,
  LayoutDashboard,
  ChevronRight,
} from "lucide-react";
import { useRouter } from "next/navigation";
import type { SessionAnalysis } from "@/lib/session-analysis";
import { SessionAnalysisChart } from "./session-analysis-chart";
import WorkoutAnalysisLoader from "./workout-analysis-loader";
import GoalProgressChart from "./goal-progress-chart";
import type { SharedGoalProgress } from "@/lib/goals";
import AthleteEvolutionChart from "./athlete-evolution-chart";
import AthleteRecovery from "./athlete-recovery";
import AthleteAccountUpgrade from "./athlete-account-upgrade";
import type { AthleteHealth } from "./athlete-recovery";
type Props = {
  athlete: {
    name: string;
    level: string;
    raceName: string;
    raceDate: string | null;
    raceDistanceKm?: number | null;
    racePace?: number | null;
    garminConnected?: boolean;
    garminConnectionLabel?: string;
  } | null;
  activities: {
    id: string;
    name: string;
    type: string;
    start: string;
    distance: number;
    duration: number;
    movingTime?: number | null;
    averageHR?: number | null;
    maxHR?: number | null;
    elevationGain?: number | null;
    laps?: {
      id: string;
      index: number;
      distanceM: number | null;
      elapsedS: number | null;
      averageHR: number | null;
      averagePower: number | null;
    }[];
  }[];
  sessions: {
    id: string;
    date: string;
    modality: string;
    title: string;
    blocks: unknown[];
    comparison: SessionAnalysis | null;
  }[];
  health: AthleteHealth[];
  goals?: SharedGoalProgress[];
  feedback?: {
    id: string;
    activityId: string | null;
    type: string;
    body: string;
    status: "approved" | "opened" | "sent";
    createdAt: string;
  }[];
  capabilities?: {
    activities: boolean;
    goals: boolean;
    messages: boolean;
    health: boolean;
    raceWrite?: boolean;
    garminWrite?: boolean;
  };
  lastSync?: string | null;
};
export default function AthletePortal({
  data,
  accessLinkToken,
  sessionBased = false,
  accountBased = false,
}: {
  data: Props;
  accessLinkToken?: string;
  sessionBased?: boolean;
  accountBased?: boolean;
}) {
  const [detail, setDetail] = useState<string | null>(null);
  const [trainingFilter, setTrainingFilter] = useState<
    "all" | "run" | "strength" | "swim" | "ride"
  >("all");
  const [isPending, startTransition] = useTransition();
  const [raceEditing, setRaceEditing] = useState(false),
    [raceSaving, setRaceSaving] = useState(false),
    [raceNotice, setRaceNotice] = useState("");
  const [raceName, setRaceName] = useState(data.athlete?.raceName || ""),
    [raceDate, setRaceDate] = useState(data.athlete?.raceDate || ""),
    [raceDistance, setRaceDistance] = useState(
      data.athlete?.raceDistanceKm?.toString() || "",
    ),
    [racePace, setRacePace] = useState(
      data.athlete?.racePace == null
        ? ""
        : `${Math.floor(data.athlete.racePace)}:${String(Math.round((data.athlete.racePace % 1) * 60)).padStart(2, "0")}`,
    );
  const [garminKey, setGarminKey] = useState(""),
    [garminNotice, setGarminNotice] = useState(""),
    [garminBusy, setGarminBusy] = useState(false),
    [editingGarminKey, setEditingGarminKey] = useState(false);
  const [tab, setTab] = useState<
    "overview" | "training" | "evolution" | "recovery" | "goals" | "feedback"
  >("overview");
  const router = useRouter();
  useEffect(() => {
    setRaceName(data.athlete?.raceName || "");
    setRaceDate(data.athlete?.raceDate || "");
    setRaceDistance(data.athlete?.raceDistanceKm?.toString() || "");
    setRacePace(
      data.athlete?.racePace == null
        ? ""
        : `${Math.floor(data.athlete.racePace)}:${String(Math.round((data.athlete.racePace % 1) * 60)).padStart(2, "0")}`,
    );
  }, [
    data.athlete?.raceName,
    data.athlete?.raceDate,
    data.athlete?.raceDistanceKm,
    data.athlete?.racePace,
  ]);
  const latestSleep = [...data.health]
    .filter((row) => row.sleepScore !== null)
    .sort((a, b) => b.date.localeCompare(a.date))[0];
  const latestBattery = [...data.health]
    .filter((row) => row.batteryNow !== null || row.batteryWake !== null)
    .sort((a, b) => b.date.localeCompare(a.date))[0];
  async function logout() {
    await fetch(
      accountBased ? "/api/athlete-auth/logout" : "/api/athlete-access/session",
      { method: accountBased ? "POST" : "DELETE" },
    );
    router.refresh();
  }
  async function saveRace(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setRaceSaving(true);
    setRaceNotice("");
    try {
      const match = /^(\d{1,2}):([0-5]\d)$/.exec(racePace);
      const paceMinPerKm = match
        ? Number(match[1]) + Number(match[2]) / 60
        : null;
      const response = await fetch("/api/athlete/me/race", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: raceName.trim() || null,
          date: raceDate || null,
          distanceKm: raceDistance ? Number(raceDistance) : null,
          paceMinPerKm,
        }),
        cache: "no-store",
      });
      const result = await response.json();
      if (!response.ok)
        throw Error(result.error || "Não foi possível salvar a prova.");
      setRaceEditing(false);
      setRaceNotice(
        result.coachNotified
          ? "Prova atualizada. Seu treinador recebeu uma notificação."
          : "Dados da prova atualizados.",
      );
      router.refresh();
    } catch (error) {
      setRaceNotice(
        error instanceof Error ? error.message : "Falha ao atualizar a prova.",
      );
    } finally {
      setRaceSaving(false);
    }
  }
  async function saveGarmin(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setGarminBusy(true);
    setGarminNotice("");
    try {
      const response = await fetch("/api/athlete/me/garmin-key", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apiKey: garminKey }),
        cache: "no-store",
      });
      const result = await response.json();
      if (!response.ok)
        throw Error(result.error || "Não foi possível conectar a Garmin.");
      setGarminKey("");
      setEditingGarminKey(false);
      setGarminNotice(
        result.connectionLabel || "Chave salva com criptografia.",
      );
      router.refresh();
    } catch (error) {
      setGarminNotice(
        error instanceof Error ? error.message : "Falha ao conectar.",
      );
    } finally {
      setGarminBusy(false);
    }
  }
  async function syncGarmin() {
    setGarminBusy(true);
    setGarminNotice("");
    try {
      const response = await fetch("/api/athlete/me/sync", { method: "POST" });
      const result = await response.json();
      if (!response.ok)
        throw Error(result.error || "Sincronização indisponível.");
      setGarminNotice(
        `Garmin sincronizado: ${result.activities} atividades e ${result.healthDays} dias de saúde.`,
      );
      router.refresh();
    } catch (error) {
      setGarminNotice(
        error instanceof Error ? error.message : "Falha ao sincronizar.",
      );
    } finally {
      setGarminBusy(false);
    }
  }
  return (
    <main className="athlete-portal">
      <header className="athlete-portal-head">
        <div className="athlete-mark">
          <Activity size={19} />
        </div>
        <span>
          COACHPULSE <i>ATLETA</i>
        </span>
        {sessionBased && (
          <button className="athlete-exit" onClick={() => void logout()}>
            <LogOut size={14} />
            Sair do perfil
          </button>
        )}
      </header>
      <section className="athlete-welcome">
        <span>SEU ESPAÇO DE TREINO</span>
        <h1>Olá, {data.athlete?.name.split(" ")[0] || "atleta"}.</h1>
        <p>Seus treinos, sua evolução, no seu ritmo.</p>
        {data.athlete?.raceName && (
          <div className="athlete-race">
            <CalendarDays size={16} />
            <span>
              {data.athlete.raceName}
              {data.athlete.raceDate
                ? ` · ${new Date(`${data.athlete.raceDate}T12:00:00Z`).toLocaleDateString("pt-BR", { day: "numeric", month: "long", timeZone: "UTC" })}`
                : ""}
            </span>
            {data.capabilities?.raceWrite && (
              <button type="button" onClick={() => setRaceEditing((v) => !v)}>
                {raceEditing ? "Cancelar" : "Atualizar prova"}
              </button>
            )}
          </div>
        )}
        {!data.athlete?.raceName && data.capabilities?.raceWrite && (
          <button
            className="athlete-race-add"
            type="button"
            onClick={() => setRaceEditing(true)}
          >
            Adicionar prova-alvo
          </button>
        )}
      </section>
      {raceEditing && data.capabilities?.raceWrite && (
        <section className="athlete-portal-section athlete-self-form">
          <div className="athlete-section-title">
            <div>
              <span>MEU CALENDÁRIO</span>
              <h2>Minha prova-alvo</h2>
            </div>
          </div>
          <form onSubmit={saveRace}>
            <label>
              Nome da prova
              <input
                maxLength={120}
                value={raceName}
                onChange={(e) => setRaceName(e.target.value)}
                placeholder="Maratona, meia maratona…"
              />
            </label>
            <div>
              <label>
                Data
                <input
                  type="date"
                  value={raceDate}
                  onChange={(e) => setRaceDate(e.target.value)}
                />
              </label>
              <label>
                Distância em km
                <input
                  type="number"
                  min="0.1"
                  max="500"
                  step="0.1"
                  value={raceDistance}
                  onChange={(e) => setRaceDistance(e.target.value)}
                />
              </label>
            </div>
            <label>
              Pace-alvo opcional (m:ss/km)
              <input
                inputMode="numeric"
                pattern="[0-9]{1,2}:[0-5][0-9]"
                placeholder="5:30"
                value={racePace}
                onChange={(e) => setRacePace(e.target.value)}
              />
            </label>
            <small>
              Ao salvar, seu treinador será notificado para considerar a prova
              no planejamento.
            </small>
            <button
              disabled={
                raceSaving ||
                (!raceName && !raceDate && !raceDistance && !racePace)
              }
            >
              {raceSaving ? "Salvando…" : "Salvar prova e avisar treinador"}
            </button>
          </form>
        </section>
      )}
      {raceNotice && (
        <p className="athlete-user-notice" role="status">
          {raceNotice}
        </p>
      )}
      <nav
        className="athlete-tabs"
        role="tablist"
        aria-label="Seções do meu perfil"
      >
        <button
          role="tab"
          aria-selected={tab === "overview"}
          onClick={() => setTab("overview")}
        >
          <LayoutDashboard size={15} />
          Meu perfil
        </button>
        {data.capabilities?.activities && (
          <button
            role="tab"
            aria-selected={tab === "training"}
            onClick={() => setTab("training")}
          >
            <Activity size={15} />
            Treinos
          </button>
        )}
        {data.capabilities?.health && (
          <button
            role="tab"
            aria-selected={tab === "recovery"}
            onClick={() => setTab("recovery")}
          >
            <Heart size={15} />
            Recuperação
          </button>
        )}
        {data.capabilities?.activities && (
          <button
            role="tab"
            aria-selected={tab === "evolution"}
            onClick={() => setTab("evolution")}
          >
            <ChartNoAxesCombined size={15} />
            Evolução
          </button>
        )}
        {data.capabilities?.goals && (
          <button
            role="tab"
            aria-selected={tab === "goals"}
            onClick={() => setTab("goals")}
          >
            <Flag size={15} />
            Desafios
          </button>
        )}
        {data.capabilities?.messages && (
          <button
            role="tab"
            aria-selected={tab === "feedback"}
            onClick={() => setTab("feedback")}
          >
            <MessageCircle size={15} />
            Feedback
          </button>
        )}
      </nav>
      <section className="athlete-portal-stats">
        <article>
          <small>TREINOS REGISTRADOS</small>
          <strong>{data.activities.length}</strong>
          <span>no histórico disponível</span>
        </article>
        <article>
          <small>DISTÂNCIA TOTAL</small>
          <strong>
            {(
              data.activities.reduce((n, a) => n + a.distance, 0) / 1000
            ).toFixed(1)}{" "}
            <i>km</i>
          </strong>
          <span>atividades visíveis pelo treinador</span>
        </article>
        <article>
          <small>SONO RECENTE</small>
          <strong>
            {latestSleep?.sleepScore ?? "—"}
            {latestSleep?.sleepScore != null ? <i>/100</i> : ""}
          </strong>
          <span>{latestSleep?.date || "Ainda sem registro"}</span>
        </article>
        <article>
          <small>BODY BATTERY</small>
          <strong>
            {latestBattery?.batteryNow ?? latestBattery?.batteryWake ?? "—"}
            {latestBattery &&
            (latestBattery.batteryNow != null ||
              latestBattery.batteryWake != null) ? (
              <i>/100</i>
            ) : (
              ""
            )}
          </strong>
          <span>{latestBattery?.date || "Ainda sem registro"}</span>
        </article>
      </section>
      {(tab === "overview" || tab === "training") && (
        <section className="athlete-portal-section">
          <div className="athlete-section-title">
            <div>
              <span>PRÓXIMOS PASSOS</span>
              <h2>Treinos programados</h2>
            </div>
          </div>
          {data.sessions.length ? (
            <div className="athlete-session-list">
              {data.sessions.slice(0, tab === "overview" ? 4 : 20).map((s) => (
                <article key={s.id}>
                  <CalendarDays size={17} />
                  <div>
                    <strong>{s.title || s.modality}</strong>
                    <span>
                      {new Date(`${s.date}T12:00:00Z`).toLocaleDateString(
                        "pt-BR",
                        {
                          weekday: "long",
                          day: "numeric",
                          month: "short",
                          timeZone: "UTC",
                        },
                      )}{" "}
                      · {s.blocks.length} blocos
                    </span>
                    {s.comparison && (
                      <div className="athlete-session-comparison">
                        <SessionAnalysisChart analysis={s.comparison} />
                        <small>
                          {s.comparison.targetCompliancePercentage === null
                            ? "Ainda não há parciais suficientes para comparar."
                            : `${s.comparison.targetCompliancePercentage.toFixed(0)}% do tempo medido dentro da faixa de ritmo.`}
                        </small>
                      </div>
                    )}
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <p className="athlete-empty">
              Seu treinador ainda não publicou treinos programados.
            </p>
          )}
        </section>
      )}
      {tab === "overview" && !!data.goals?.length && (
        <section className="athlete-portal-section athlete-goal-glance">
          <div className="athlete-section-title">
            <div>
              <span>MEUS DESAFIOS</span>
              <h2>Progresso atual</h2>
            </div>
            <button onClick={() => setTab("goals")}>
              Ver todos <ChevronRight size={14} />
            </button>
          </div>
          {data.goals.slice(0, 2).map((goal) => (
            <article key={goal.goal.id}>
              <strong>{goal.goal.title}</strong>
              <span>
                {goal.goal.goalType === "distance" &&
                goal.goal.targetDistanceM !== null
                  ? `${(goal.actualDistanceM / 1000).toFixed(1)} / ${(goal.goal.targetDistanceM / 1000).toFixed(0)} km`
                  : goal.goal.goalType === "race"
                    ? `Faltam ${goal.raceDays ?? "—"} dias · ${goal.actualSessions} corridas`
                    : `${goal.actualSessions} / ${goal.targetSessions} corridas`}
              </span>
            </article>
          ))}
        </section>
      )}
      {tab === "overview" && sessionBased && !accountBased && (
        <AthleteAccountUpgrade />
      )}
      {tab === "overview" && data.capabilities?.garminWrite && (
        <section className="athlete-portal-section athlete-garmin-connection">
          <div className="athlete-section-title">
            <div>
              <span>MEUS DADOS</span>
              <h2>Conexão Garmin</h2>
            </div>
            <span>{data.athlete?.garminConnectionLabel || "Desconectado"}</span>
          </div>
          {data.athlete?.garminConnected && !editingGarminKey ? (
            <>
              <p>A chave fica cifrada no servidor e não é exibida novamente.</p>
              <div>
                <button
                  type="button"
                  disabled={garminBusy}
                  onClick={() => void syncGarmin()}
                >
                  {garminBusy
                    ? "Sincronizando…"
                    : "Sincronizar meus treinos e saúde"}
                </button>
                <button
                  type="button"
                  disabled={garminBusy}
                  onClick={() => {
                    setGarminKey("");
                    setEditingGarminKey(true);
                  }}
                >
                  Trocar chave Garmin
                </button>
                <button
                  type="button"
                  disabled={garminBusy}
                  onClick={async () => {
                    setGarminBusy(true);
                    try {
                      const r = await fetch("/api/athlete/me/garmin-key", {
                        method: "DELETE",
                      });
                      if (!r.ok) throw Error("Não foi possível desconectar.");
                      setGarminNotice("Conta Garmin desconectada.");
                      router.refresh();
                    } catch (e) {
                      setGarminNotice(
                        e instanceof Error
                          ? e.message
                          : "Falha ao desconectar.",
                      );
                    } finally {
                      setGarminBusy(false);
                    }
                  }}
                >
                  Desconectar
                </button>
              </div>
            </>
          ) : (
            <form onSubmit={saveGarmin}>
              <label htmlFor="athlete-personal-api">Personal API Key</label>
              <input
                id="athlete-personal-api"
                type="password"
                autoComplete="new-password"
                minLength={16}
                maxLength={4096}
                required
                value={garminKey}
                onChange={(e) => setGarminKey(e.target.value)}
                placeholder="Cole sua chave Garmin"
              />
              <small>
                A chave é usada apenas no servidor, cifrada em repouso e nunca
                mostrada no navegador.
              </small>
              <button disabled={garminBusy || !garminKey}>
                {garminBusy
                  ? "Salvando…"
                  : data.athlete?.garminConnected
                    ? "Salvar nova chave"
                    : "Conectar minha Garmin"}
              </button>
              {editingGarminKey && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingGarminKey(false);
                    setGarminKey("");
                  }}
                >
                  Cancelar
                </button>
              )}
            </form>
          )}
          {garminNotice && <p role="status">{garminNotice}</p>}
        </section>
      )}
      {data.capabilities?.goals && tab === "goals" && (
        <section className="athlete-portal-section athlete-goals">
          <div className="athlete-section-title">
            <div>
              <span>METAS COMPARTILHADAS</span>
              <h2>Desafios em andamento</h2>
              <small>
                {data.lastSync
                  ? `Dados sincronizados em ${new Date(data.lastSync).toLocaleString("pt-BR")}`
                  : "Sem sincronização registrada"}
              </small>
            </div>
            <button
              type="button"
              disabled={isPending}
              onClick={() => startTransition(() => router.refresh())}
            >
              {isPending ? "Recalculando…" : "Recalcular após sincronização"}
            </button>
          </div>
          {data.goals?.length ? (
            data.goals.map((progress) => (
              <article className="athlete-goal-card" key={progress.goal.id}>
                <div>
                  <strong>{progress.goal.title}</strong>
                  <span>
                    {progress.status === "ahead"
                      ? "Adiantado"
                      : progress.status === "behind"
                        ? "Ajuste gradual"
                        : progress.status === "complete"
                          ? "Concluída"
                          : "No ritmo"}
                  </span>
                </div>
                {progress.goal.goalType === "race" &&
                  progress.goal.raceDate && (
                    <p>
                      {progress.raceDays !== null && progress.raceDays >= 0
                        ? `Faltam ${progress.raceDays} dias para ${progress.goal.raceName}`
                        : `${progress.goal.raceName} · ${new Date(`${progress.goal.raceDate}T12:00:00Z`).toLocaleDateString("pt-BR", { timeZone: "UTC" })}`}
                    </p>
                  )}
                <p>
                  {(progress.actualDistanceM / 1000).toFixed(1)} km ·{" "}
                  {progress.actualSessions} corridas ·{" "}
                  {progress.remainingSessions} sessões restantes
                </p>
                <div
                  className="athlete-goal-progress"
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
                <strong className="athlete-goal-percent">
                  {progress.progressPercent.toFixed(0)}% da meta
                </strong>
                {progress.expectedDistanceM !== null && (
                  <small>
                    {(progress.expectedDistanceM / 1000).toFixed(1)} km
                    esperados até hoje · saldo{" "}
                    {(progress.distanceRemainingM! / 1000).toFixed(1)} km
                    {progress.requiredMPerRemainingSession !== null
                      ? ` · ${(progress.requiredMPerRemainingSession / 1000).toFixed(1)} km por sessão restante`
                      : ""}
                  </small>
                )}
                <GoalProgressChart progress={progress} />
                <p>{progress.guidance}</p>
                {progress.seasonalNote && <p>{progress.seasonalNote}</p>}
              </article>
            ))
          ) : (
            <p className="athlete-empty">
              Seu treinador ainda não criou desafios para você.
            </p>
          )}
        </section>
      )}
      {tab === "evolution" && data.capabilities?.activities && (
        <section className="athlete-portal-section">
          <div className="athlete-section-title">
            <div>
              <span>EVOLUÇÃO</span>
              <h2>Seu ritmo e volume de corrida</h2>
            </div>
          </div>
          <AthleteEvolutionChart activities={data.activities} />
        </section>
      )}
      {tab === "recovery" && data.capabilities?.health && (
        <section className="athlete-portal-section">
          <div className="athlete-section-title">
            <div>
              <span>PRONTIDÃO E RECUPERAÇÃO</span>
              <h2>Seus sinais recentes</h2>
            </div>
          </div>
          <AthleteRecovery health={data.health} />
        </section>
      )}
      {(tab === "overview" || tab === "training") &&
        data.capabilities?.activities && (
          <section className="athlete-portal-section">
            <div className="athlete-section-title">
              <div>
                <span>HISTÓRICO</span>
                <h2>Atividades recentes</h2>
              </div>
            </div>
            {tab === "training" && (
              <div
                className="athlete-training-filters"
                role="group"
                aria-label="Filtrar meus treinos"
              >
                {(
                  [
                    ["all", "Todos"],
                    ["run", "Corrida"],
                    ["strength", "Força"],
                    ["swim", "Natação"],
                    ["ride", "Ciclismo"],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    type="button"
                    key={value}
                    aria-pressed={trainingFilter === value}
                    onClick={() => setTrainingFilter(value)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
            {data.activities.length ? (
              <div className="athlete-activity-list">
                {data.activities
                  .filter(
                    (activity) =>
                      trainingFilter === "all" ||
                      (trainingFilter === "run" &&
                        /run|corrida|trail/i.test(activity.type)) ||
                      (trainingFilter === "strength" &&
                        /strength|força|weight/i.test(activity.type)) ||
                      (trainingFilter === "swim" &&
                        /swim|natação/i.test(activity.type)) ||
                      (trainingFilter === "ride" &&
                        /ride|cycl|bike|ciclismo/i.test(activity.type)),
                  )
                  .slice(0, tab === "overview" ? 5 : 100)
                  .map((a) => (
                    <article key={a.id}>
                      <button
                        onClick={() => setDetail(detail === a.id ? null : a.id)}
                        aria-expanded={detail === a.id}
                      >
                        <Activity size={17} />
                        <div>
                          <strong>{a.name}</strong>
                          <span>
                            {new Date(a.start).toLocaleDateString("pt-BR", {
                              weekday: "short",
                              day: "numeric",
                              month: "short",
                            })}{" "}
                            · {a.type}
                          </span>
                        </div>
                        <b>
                          {a.distance > 0
                            ? `${(a.distance / 1000).toFixed(1)} km`
                            : "Sessão"}
                        </b>
                      </button>
                      {detail === a.id && (
                        <div className="athlete-activity-detail">
                          <span>
                            <Timer size={14} />{" "}
                            {Math.round((a.movingTime ?? a.duration) / 60)} min
                            em movimento
                          </span>
                          {a.averageHR != null && (
                            <span>
                              <Heart size={14} /> FC média {a.averageHR} bpm
                            </span>
                          )}
                          {a.elevationGain != null && (
                            <span>
                              <MapPin size={14} /> +
                              {Math.round(a.elevationGain)} m
                            </span>
                          )}
                          {a.laps?.length ? (
                            <div>
                              <strong>Parciais e blocos</strong>
                              {a.laps.map((l) => (
                                <small key={l.id}>
                                  Bloco {l.index} ·{" "}
                                  {l.distanceM
                                    ? `${(l.distanceM / 1000).toFixed(2)} km`
                                    : ""}{" "}
                                  ·{" "}
                                  {l.elapsedS
                                    ? `${Math.round(l.elapsedS / 60)} min`
                                    : ""}
                                  {l.averagePower
                                    ? ` · ${Math.round(l.averagePower)} W`
                                    : ""}
                                </small>
                              ))}
                            </div>
                          ) : null}
                          {(accessLinkToken || sessionBased) && (
                            <WorkoutAnalysisLoader
                              key={a.id}
                              endpoint={
                                accountBased
                                  ? `/api/athlete-auth/session/activities/${encodeURIComponent(a.id)}`
                                  : sessionBased
                                    ? `/api/athlete-access/session/activities/${encodeURIComponent(a.id)}`
                                    : `/api/athlete-access/${encodeURIComponent(accessLinkToken!)}/activities/${encodeURIComponent(a.id)}`
                              }
                            />
                          )}
                        </div>
                      )}
                    </article>
                  ))}
              </div>
            ) : (
              <p className="athlete-empty">
                Nenhuma atividade está compartilhada neste link.
              </p>
            )}
          </section>
        )}
      {tab === "feedback" && data.capabilities?.messages && (
        <section className="athlete-portal-section athlete-feedback">
          <div className="athlete-section-title">
            <div>
              <span>COMUNICAÇÃO COM O TREINADOR</span>
              <h2>Feedback e orientações</h2>
            </div>
          </div>
          {data.feedback?.length ? (
            data.feedback.map((message) => (
              <article key={message.id}>
                <header>
                  <strong>
                    {message.type === "post-workout"
                      ? "Resumo pós-treino"
                      : "Mensagem do treinador"}
                  </strong>
                  <span>
                    {message.status === "approved"
                      ? "Feedback revisado"
                      : message.status === "opened"
                        ? "WhatsApp aberto · envio não confirmado"
                        : "Envio registrado"}
                  </span>
                </header>
                <small>
                  {new Date(message.createdAt).toLocaleString("pt-BR")}
                </small>
                <p>{message.body}</p>
                <button
                  onClick={() =>
                    void navigator.clipboard.writeText(message.body)
                  }
                >
                  Copiar texto
                </button>
              </article>
            ))
          ) : (
            <p className="athlete-empty">
              Seu treinador ainda não compartilhou feedback.
            </p>
          )}
          <small className="athlete-message-caveat">
            “WhatsApp aberto” não confirma que a mensagem foi enviada ou
            recebida.
          </small>
        </section>
      )}
      <footer className="athlete-portal-footer">
        Compartilhado com você pelo seu treinador · CoachPulse Garmin
      </footer>
    </main>
  );
}
