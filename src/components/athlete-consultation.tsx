"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Activity,
  ArrowLeft,
  ArrowLeftRight,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Clipboard,
  Pencil,
  RefreshCw,
  Send,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { attendance, getPlan, whatsappLink } from "@/lib/attendance";
import {
  evolutionReport,
  raceCountdown,
  readiness,
  suggestions,
} from "@/lib/consultation";
import { dayKey, shiftDay } from "@/lib/dates";
import {
  modalities,
  type EvolutionPeriod,
  type ManagedAthlete,
  type Schedule,
  type TrainingPlan,
} from "@/lib/management-types";
import AthleteForm from "./athlete-form";
import GoalManager from "./goal-manager";
import AthleteRaceManager from "./athlete-race-manager";

type Props = { initialData: ManagedAthlete };
const status = {
  realizado: ["✅", "Realizado"],
  falta: ["❌", "Falta"],
  remanejado: ["🔄", "Remanejado"],
  pendente: ["⏳", "Pendente"],
  descanso: ["⚪", "Descanso"],
  sem_dados: ["⚪", "Sem dados"],
} as const;
const fmtPace = (pace: number | null) => {
  if (pace == null || !Number.isFinite(pace)) return "—";
  const total = Math.round(pace * 60);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}/km`;
};
const fmtDate = (value: string) =>
  new Date(`${value}T12:00:00`).toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "short",
  });
const weekStart = (date: string) =>
  shiftDay(date, -(Number(new Date(`${date}T12:00:00Z`).getUTCDay() || 7) - 1));

export default function AthleteConsultation({ initialData }: Props) {
  const [data, setData] = useState(initialData);
  const [schedule, setSchedule] = useState<Schedule>(
    initialData.profile.schedule,
  );
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [edit, setEdit] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportCopied, setReportCopied] = useState(false);
  const [note, setNote] = useState("");
  const [weekOffset, setWeekOffset] = useState(0);
  const [selectedDate, setSelectedDate] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [moveMode, setMoveMode] = useState<"move" | "swap">("swap");
  const [draftPlan, setDraftPlan] = useState<TrainingPlan | null>(null);
  const [savingPlan, setSavingPlan] = useState(false);
  const [savingNote, setSavingNote] = useState(false);
  const [savingMove, setSavingMove] = useState(false);
  const [dark, setDark] = useState(false);
  const reportDialog = useRef<HTMLDivElement>(null);
  const reportClose = useRef<HTMLButtonElement>(null);
  const demo = data.profile.demo;
  const today = dayKey(new Date());
  const rangeStart = shiftDay(weekStart(dayKey(new Date())), weekOffset * 7);
  const days = Array.from({ length: 7 }, (_, index) =>
    shiftDay(rangeStart, index),
  );
  const realNow = new Date();
  const queryStart = [
    days[0],
    schedule.effectiveFrom,
    data.athlete.coverageStart,
  ]
    .filter((value): value is string => !!value)
    .sort()
    .at(-1)!;
  const requiredDays = Math.max(
    1,
    Math.floor(
      (Date.parse(`${today}T12:00:00Z`) -
        Date.parse(`${queryStart}T12:00:00Z`)) /
        86400000,
    ) + 1,
  );
  const entries = attendance(data.athlete, schedule, realNow, requiredDays);
  const entryMap = new Map(entries.map((entry) => [entry.date, entry]));
  const readinessData = readiness(data.athlete);
  const raceDays = raceCountdown(data.profile.raceDate);
  const report = evolutionReport(data.athlete, schedule);
  const thirtyDaysAgo = shiftDay(today, -29);
  const averagePace = data.athlete.activities
    .filter((item) => {
      const start = new Date(item.start);
      if (Number.isNaN(start.getTime())) return false;
      const date = dayKey(start);
      return (
        date >= thirtyDaysAgo &&
        date <= today &&
        /running|trail|treadmill|corrida/i.test(item.type) &&
        item.distance > 0 &&
        item.duration > 0
      );
    })
    .reduce(
      (acc, item) => ({
        distance: acc.distance + item.distance,
        duration: acc.duration + item.duration,
      }),
      { distance: 0, duration: 0 },
    );
  const pace = averagePace.distance
    ? averagePace.duration / 60 / (averagePace.distance / 1000)
    : null;
  const reportText = `Relatório de evolução — ${data.profile.name}\n${report.first ? `Primeiros 30 dias (${fmtDate(report.first.start)}–${fmtDate(report.first.end)}): ${report.first.runningKm.toFixed(1)} km, pace ${fmtPace(report.first.pace)}, FC média ${report.first.averageHR == null ? "indisponível" : `${report.first.averageHR.toFixed(0)} bpm`}, eficiência ${report.first.efficiency == null ? "indisponível" : report.first.efficiency.toFixed(3)}, aderência ${report.first.attendance == null ? "indisponível" : `${report.first.attendance.toFixed(0)}%`}.` : "Primeiros 30 dias: dados indisponíveis."}\n${report.last ? `Últimos 30 dias (${fmtDate(report.last.start)}–${fmtDate(report.last.end)}): ${report.last.runningKm.toFixed(1)} km, pace ${fmtPace(report.last.pace)}, FC média ${report.last.averageHR == null ? "indisponível" : `${report.last.averageHR.toFixed(0)} bpm`}, eficiência ${report.last.efficiency == null ? "indisponível" : report.last.efficiency.toFixed(3)}, aderência ${report.last.attendance == null ? "indisponível" : `${report.last.attendance.toFixed(0)}%`}.` : "Últimos 30 dias: dados indisponíveis."}\n${report.overlapping ? "Os períodos se sobrepõem; não são comparáveis como janelas independentes. " : ""}${report.caveats.join(" ")}`;
  useEffect(() => {
    try {
      const saved = localStorage.getItem("coachpulse-theme");
      const isDark = saved === "dark";
      document.documentElement.dataset.theme = isDark ? "dark" : "light";
      setDark(isDark);
    } catch {
      /* preferência indisponível */
    }
  }, []);
  useEffect(() => {
    if (!reportOpen) return;
    const previous =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    reportClose.current?.focus();
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setReportOpen(false);
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("keydown", closeOnEscape);
      previous?.focus();
    };
  }, [reportOpen]);
  function reportKeydown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      setReportOpen(false);
      return;
    }
    if (event.key !== "Tab" || !reportDialog.current) return;
    const items = [
      ...reportDialog.current.querySelectorAll<HTMLElement>(
        "button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled])",
      ),
    ];
    if (!items.length) return;
    if (event.shiftKey && document.activeElement === items[0]) {
      event.preventDefault();
      items[items.length - 1].focus();
    } else if (
      !event.shiftKey &&
      document.activeElement === items[items.length - 1]
    ) {
      event.preventDefault();
      items[0].focus();
    }
  }
  function changeTheme() {
    const next = !dark;
    setDark(next);
    document.documentElement.dataset.theme = next ? "dark" : "light";
    try {
      localStorage.setItem("coachpulse-theme", next ? "dark" : "light");
    } catch {
      /* preferência indisponível */
    }
  }
  async function refresh() {
    const response = await fetch(
      `/api/athletes/${encodeURIComponent(data.profile.id)}`,
      { cache: "no-store" },
    );
    const result = await response.json().catch(() => null);
    if (!response.ok)
      throw new Error(
        typeof result?.error === "string"
          ? result.error
          : "Não foi possível atualizar os dados.",
      );
    setData(result as ManagedAthlete);
    setSchedule((result as ManagedAthlete).profile.schedule);
  }
  async function sync() {
    if (demo) return;
    setBusy(true);
    setNotice("");
    try {
      const response = await fetch(
        `/api/athletes/${encodeURIComponent(data.profile.id)}/sync`,
        { method: "POST" },
      );
      const result = await response.json().catch(() => null);
      if (!response.ok || result?.error)
        throw new Error(
          typeof result?.error === "string"
            ? result.error
            : "Sincronização não concluída.",
        );
      await refresh();
      setNotice("Sincronização concluída.");
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : "Falha na sincronização.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function savePlan(date: string, plan: TrainingPlan) {
    if (demo) return;
    try {
      const response = await fetch(
        `/api/athletes/${encodeURIComponent(data.profile.id)}/schedule`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ date, plan }),
        },
      );
      const result = await response.json().catch(() => null);
      if (!response.ok)
        throw new Error(
          typeof result?.error === "string"
            ? result.error
            : "Não foi possível salvar o treino.",
        );
      await refresh();
      setNotice("Treino atualizado.");
      setSelectedDate("");
      setDraftPlan(null);
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : "Falha ao salvar o treino.",
      );
    } finally {
      setSavingPlan(false);
    }
  }
  async function moveDays() {
    if (demo || !from || !to) return;
    setSavingMove(true);
    setNotice("");
    try {
      const response = await fetch(
        `/api/athletes/${encodeURIComponent(data.profile.id)}/schedule`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ from, to, mode: moveMode }),
        },
      );
      const result = await response.json().catch(() => null);
      if (!response.ok)
        throw new Error(
          typeof result?.error === "string"
            ? result.error
            : "Não foi possível remanejar os treinos.",
        );
      await refresh();
      setNotice("Calendário atualizado.");
      setFrom("");
      setTo("");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Falha ao remanejar.");
    } finally {
      setSavingMove(false);
    }
  }
  async function addNote() {
    if (demo || !note.trim()) return;
    setSavingNote(true);
    setNotice("");
    try {
      const response = await fetch(
        `/api/athletes/${encodeURIComponent(data.profile.id)}/notes`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: note.trim() }),
        },
      );
      const result = await response.json().catch(() => null);
      if (!response.ok)
        throw new Error(
          typeof result?.error === "string"
            ? result.error
            : "Não foi possível salvar a nota.",
        );
      setNote("");
      await refresh();
      setNotice("Nota registrada.");
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : "Falha ao registrar a nota.",
      );
    } finally {
      setSavingNote(false);
    }
  }
  async function copyReport() {
    try {
      await navigator.clipboard.writeText(reportText);
    } catch {
      const element = document.createElement("textarea");
      element.value = reportText;
      element.style.position = "fixed";
      element.style.opacity = "0";
      document.body.append(element);
      element.select();
      document.execCommand("copy");
      element.remove();
    }
    setReportCopied(true);
  }

  return (
    <main className="mg-page mg-consultation">
      <div className="mg-consult-top">
        <Link href="/?tab=coach" className="mg-back">
          <ArrowLeft size={16} /> Voltar ao painel
        </Link>
        <div className="mg-top-tools">
          {demo && <span className="mg-demo">DEMO · SOMENTE LEITURA</span>}
          <Button variant="outline" size="sm" onClick={changeTheme}>
            {dark ? "Tema claro" : "Tema escuro"}
          </Button>
        </div>
      </div>
      {notice && (
        <div className="mg-error mg-notice" role="status">
          {notice}
          <button onClick={() => setNotice("")} aria-label="Fechar">
            <X size={15} />
          </button>
        </div>
      )}
      <header className="mg-profile-head">
        <div className="mg-profile-ident">
          <span className={`mg-avatar mg-avatar-large${demo ? " demo" : ""}`}>
            {data.profile.name
              .trim()
              .split(/\s+/)
              .slice(0, 2)
              .map((part) => part[0]?.toUpperCase())
              .join("")}
          </span>
          <div>
            <span className="mg-eyebrow">CONSULTA DO ATLETA</span>
            <h1>{data.profile.name}</h1>
            <p>
              {data.profile.level} · {data.profile.connectionLabel}
            </p>
          </div>
        </div>
        <div className="mg-profile-actions">
          {!demo && (
            <Button variant="outline" onClick={() => setEdit(true)}>
              <Pencil size={15} /> Editar perfil
            </Button>
          )}
          {!demo && (
            <Button onClick={() => void sync()} disabled={busy}>
              <RefreshCw size={15} className={busy ? "spin" : ""} />
              {busy ? "Sincronizando" : "Sincronizar"}
            </Button>
          )}
        </div>
      </header>
      <section className="mg-summary-grid">
        <article className="mg-summary-card mg-race-card">
          <span className="mg-summary-icon">
            <CalendarDays size={17} />
          </span>
          <small>PRÓXIMA PROVA</small>
          <strong>{data.profile.raceName || "Sem prova cadastrada"}</strong>
          <span>
            {raceDays == null
              ? "Defina a data da prova"
              : raceDays < 0
                ? `Há ${Math.abs(raceDays)} dias`
                : raceDays === 0
                  ? "É hoje"
                  : `Faltam ${raceDays} dias`}
            {data.profile.raceDistanceKm
              ? ` · ${data.profile.raceDistanceKm} km`
              : ""}
          </span>
          <small>PACE OBJETIVO</small>
          <strong>{fmtPace(data.profile.racePace)}</strong>
        </article>
        <article className="mg-summary-card">
          <span className="mg-summary-icon">
            <Activity size={17} />
          </span>
          <small>PACE MÉDIO ATUAL</small>
          <strong>{fmtPace(pace)}</strong>
          <span>Corridas dos últimos 30 dias</span>
          {pace !== null && data.profile.racePace !== null && (
            <small>
              {Math.round(Math.abs(pace - data.profile.racePace) * 60)} s/km{" "}
              {pace >= data.profile.racePace ? "acima" : "abaixo"} do pace
              objetivo. Média de treinos, não previsão de prova.
            </small>
          )}
        </article>
        <article className="mg-summary-card">
          <span className="mg-summary-icon">
            <Activity size={17} />
          </span>
          <small>PRONTIDÃO ESTIMADA</small>
          <strong>
            {readinessData.score == null ? "—" : `${readinessData.score}%`}
          </strong>
          <div
            className="mg-thermometer"
            role="meter"
            aria-label="Prontidão estimada"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={readinessData.score ?? undefined}
          >
            <i style={{ width: `${readinessData.score ?? 0}%` }} />
          </div>
          <span>{readinessData.label}</span>
          <small>
            Indicadores e heurísticas disponíveis, não uma fórmula oficial
            Garmin nem diagnóstico.
          </small>
        </article>
      </section>
      <GoalManager fixedAthleteId={data.profile.id} readOnly={demo} />
      <AthleteRaceManager athleteId={data.profile.id} readOnly={demo} />
      <section className="mg-consult-section">
        <div className="mg-section-head">
          <div>
            <span className="mg-eyebrow">PLANEJAMENTO</span>
            <h2>Calendário semanal</h2>
          </div>
          <div className="mg-calendar-nav">
            <button
              className="mg-icon"
              onClick={() => setWeekOffset((n) => n - 1)}
              aria-label="Semana anterior"
            >
              <ChevronLeft size={17} />
            </button>
            <span>
              {fmtDate(days[0])} – {fmtDate(days[6])}
            </span>
            <button
              className="mg-icon"
              onClick={() => setWeekOffset((n) => n + 1)}
              aria-label="Próxima semana"
            >
              <ChevronRight size={17} />
            </button>
          </div>
        </div>
        <div className="mg-calendar">
          {days.map((date) => {
            const entry = entryMap.get(date);
            const plan = getPlan(schedule, date);
            const future = date > today;
            const effective =
              date >= schedule.effectiveFrom &&
              (!data.athlete.coverageStart ||
                date >= data.athlete.coverageStart);
            const state = future
              ? !effective
                ? "sem_dados"
                : plan.modality === "Descanso"
                  ? "descanso"
                  : "pendente"
              : (entry?.status ?? "sem_dados");
            const [symbol, label] = status[state];
            const selected = selectedDate === date;
            const moved = !!(plan.movedFrom || plan.movedTo);
            return (
              <div
                className={`mg-day${selected ? " selected" : ""}`}
                key={date}
              >
                <button
                  className="mg-day-main"
                  disabled={demo}
                  title={
                    moved
                      ? "Dia remanejado: você pode ajustar metas e modalidade sem apagar o remanejamento."
                      : undefined
                  }
                  onClick={() => {
                    setSelectedDate(selected ? "" : date);
                    setDraftPlan(
                      selected
                        ? null
                        : {
                            modality: plan.modality,
                            distanceKm: plan.distanceKm,
                            durationMinutes: plan.durationMinutes,
                          },
                    );
                  }}
                >
                  <span>
                    {new Date(`${date}T12:00:00Z`).toLocaleDateString("pt-BR", {
                      weekday: "short",
                      timeZone: "UTC",
                    })}
                  </span>
                  <strong>{date.slice(-2)}</strong>
                  <i>{symbol}</i>
                  <b>{plan.modality}</b>
                  <small>{label}</small>
                  {(plan.distanceKm || plan.durationMinutes) && (
                    <small>
                      {[
                        plan.distanceKm && `${plan.distanceKm} km`,
                        plan.durationMinutes && `${plan.durationMinutes} min`,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </small>
                  )}
                </button>
                {plan.movedFrom && (
                  <span className="mg-moved">
                    Veio de {fmtDate(plan.movedFrom)}
                  </span>
                )}
                {plan.movedTo && (
                  <span className="mg-moved">
                    Movido para {fmtDate(plan.movedTo)}
                  </span>
                )}
                {selected && !demo && draftPlan && (
                  <div className="mg-day-edit">
                    <select
                      aria-label="Modalidade do treino selecionado"
                      value={draftPlan.modality}
                      onChange={(e) =>
                        setDraftPlan({
                          ...draftPlan,
                          modality: e.target.value as TrainingPlan["modality"],
                          ...(e.target.value === "Descanso"
                            ? { distanceKm: null, durationMinutes: null }
                            : {}),
                        })
                      }
                    >
                      {modalities.map((m) => (
                        <option key={m}>{m}</option>
                      ))}
                    </select>
                    <input
                      aria-label="Meta de distância em km"
                      disabled={draftPlan.modality === "Descanso"}
                      type="number"
                      min="0.1"
                      step=".1"
                      placeholder="km"
                      value={draftPlan.distanceKm ?? ""}
                      onChange={(e) =>
                        setDraftPlan({
                          ...draftPlan,
                          distanceKm: e.target.value
                            ? Number(e.target.value)
                            : null,
                        })
                      }
                    />
                    <input
                      aria-label="Meta de duração em minutos"
                      disabled={draftPlan.modality === "Descanso"}
                      type="number"
                      min="1"
                      step="1"
                      placeholder="min"
                      value={draftPlan.durationMinutes ?? ""}
                      onChange={(e) =>
                        setDraftPlan({
                          ...draftPlan,
                          durationMinutes: e.target.value
                            ? Number(e.target.value)
                            : null,
                        })
                      }
                    />
                    <Button
                      size="sm"
                      disabled={savingPlan}
                      onClick={() => {
                        setSavingPlan(true);
                        void savePlan(date, draftPlan);
                      }}
                    >
                      {" "}
                      {savingPlan ? "Salvando..." : "Salvar treino"}
                    </Button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
        {!demo && (
          <div className="mg-reschedule">
            <strong>
              <ArrowLeftRight size={16} /> Remanejar nesta semana
            </strong>
            <select
              aria-label="Treino de origem"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            >
              <option value="">Origem</option>
              {days.map((date) => (
                <option key={date} value={date}>
                  {fmtDate(date)} · {getPlan(schedule, date).modality}
                </option>
              ))}
            </select>
            <select
              aria-label="Destino"
              value={to}
              onChange={(e) => setTo(e.target.value)}
            >
              <option value="">Destino</option>
              {days
                .filter((date) => date !== from)
                .map((date) => (
                  <option key={date} value={date}>
                    {fmtDate(date)} · {getPlan(schedule, date).modality}
                  </option>
                ))}
            </select>
            <select
              aria-label="Modo de remanejamento"
              value={moveMode}
              onChange={(e) => setMoveMode(e.target.value as "move" | "swap")}
            >
              <option value="swap">Trocar dias</option>
              <option value="move">Mover para folga</option>
            </select>
            <Button
              size="sm"
              variant="outline"
              disabled={!from || !to || savingMove}
              onClick={() => void moveDays()}
            >
              {savingMove ? "Aplicando..." : "Aplicar"}
            </Button>
          </div>
        )}
        <p className="mg-calendar-key">
          ✅ Realizado　❌ Falta　🔄 Remanejado　⏳ Pendente　⚪ Descanso ou sem
          dados
        </p>
      </section>
      <div className="mg-insight-grid">
        <section className="mg-consult-section">
          <div className="mg-section-head">
            <div>
              <span className="mg-eyebrow">CONTEXTO</span>
              <h2>Alertas e prontidão</h2>
            </div>
          </div>
          {data.alerts.length ? (
            data.alerts.map((alert) => (
              <article className="mg-alert" key={alert.id}>
                <strong>{alert.title}</strong>
                <span>{alert.detail}</span>
                <small>{fmtDate(alert.date)}</small>
              </article>
            ))
          ) : (
            <p className="mg-muted">Nenhum alerta registrado.</p>
          )}
          <div className="mg-readiness">
            <strong>{readinessData.label}</strong>
            {readinessData.reasons.map((reason, index) => (
              <p key={index}>{reason}</p>
            ))}
          </div>
          {whatsappLink(data.profile) && (
            <a
              className="mg-whatsapp"
              target="_blank"
              rel="noopener noreferrer"
              href={whatsappLink(data.profile)!}
            >
              Abrir conversa no WhatsApp <Send size={14} />
            </a>
          )}
        </section>
        <section className="mg-consult-section">
          <div className="mg-section-head">
            <div>
              <span className="mg-eyebrow">PRÓXIMOS PASSOS</span>
              <h2>Sugestões de treino</h2>
            </div>
          </div>
          <ul className="mg-suggestions">
            {suggestions(data.athlete, schedule)
              .slice(0, 3)
              .map((item, index) => (
                <li key={index}>
                  <Check size={15} />
                  {item}
                </li>
              ))}
          </ul>
        </section>
      </div>
      <section className="mg-consult-section mg-notes-section">
        <div className="mg-section-head">
          <div>
            <span className="mg-eyebrow">ACOMPANHAMENTO</span>
            <h2>Diário do treinador</h2>
          </div>
        </div>
        {!demo && (
          <div className="mg-note-compose">
            <textarea
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Registre uma observação da consulta..."
            />
            <Button
              size="sm"
              onClick={() => void addNote()}
              disabled={!note.trim() || savingNote}
            >
              <Send size={14} />
              {savingNote ? "Salvando..." : "Registrar nota"}
            </Button>
          </div>
        )}
        {data.notes.length ? (
          data.notes.map((item) => (
            <article className="mg-note" key={item.id}>
              <p>{item.text}</p>
              <time>{new Date(item.createdAt).toLocaleString("pt-BR")}</time>
            </article>
          ))
        ) : (
          <p className="mg-muted">Nenhuma nota registrada.</p>
        )}
      </section>
      <section className="mg-report-strip">
        <div>
          <span className="mg-eyebrow">VISÃO COMPARATIVA</span>
          <h2>Evolução em 30 dias</h2>
          <p>
            Volume, pace e aderência com cobertura e limitações explicitadas.
          </p>
        </div>
        <Button
          onClick={() => {
            setReportOpen(true);
            setReportCopied(false);
          }}
        >
          Gerar Relatório de Evolução do Aluno
        </Button>
      </section>
      {edit && (
        <AthleteForm
          profile={data.profile}
          onClose={() => setEdit(false)}
          onSaved={async () => {
            setEdit(false);
            await refresh();
          }}
        />
      )}
      {reportOpen && (
        <div
          className="mg-overlay"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setReportOpen(false);
          }}
        >
          <div
            className="mg-dialog mg-report-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="mg-report-title"
            ref={reportDialog}
            onKeyDown={reportKeydown}
          >
            <header className="mg-dialog-head">
              <div>
                <span className="mg-eyebrow">RELATÓRIO</span>
                <h2 id="mg-report-title">Evolução de {data.profile.name}</h2>
              </div>
              <button
                ref={reportClose}
                className="mg-icon"
                onClick={() => setReportOpen(false)}
                aria-label="Fechar"
              >
                <X size={18} />
              </button>
            </header>
            <div className="mg-report-body">
              <div className="mg-periods">
                {(
                  [
                    { title: "Primeiros 30 dias", value: report.first },
                    { title: "Últimos 30 dias", value: report.last },
                  ] satisfies { title: string; value: EvolutionPeriod | null }[]
                ).map(({ title, value }) => (
                  <article className="mg-period" key={title}>
                    <strong>{title}</strong>
                    {value ? (
                      <>
                        <small>
                          {fmtDate(value.start)} – {fmtDate(value.end)}
                        </small>
                        <div>
                          <span>
                            Corrida
                            <strong>{value.runningKm.toFixed(1)} km</strong>
                          </span>
                          <span>
                            Pace<strong>{fmtPace(value.pace)}</strong>
                          </span>
                          <span>
                            FC média
                            <strong>
                              {value.averageHR == null
                                ? "—"
                                : `${value.averageHR.toFixed(0)} bpm`}
                            </strong>
                          </span>
                          <span>
                            Eficiência
                            <strong>
                              {value.efficiency == null
                                ? "—"
                                : `${value.efficiency.toFixed(3)} km/h/bpm`}
                            </strong>
                          </span>
                          <span>
                            Aderência
                            <strong>
                              {value.attendance == null
                                ? "Indisponível"
                                : `${value.attendance.toFixed(0)}%`}
                            </strong>
                          </span>
                        </div>
                        <small>
                          {value.complete
                            ? "Cobertura completa"
                            : "Cobertura parcial"}
                          ; {value.completed}/{value.prescribed} treinos
                          cobertos
                        </small>
                      </>
                    ) : (
                      <p className="mg-muted">
                        Dados insuficientes para este período (menos de 30 dias
                        úteis de cobertura).
                      </p>
                    )}
                  </article>
                ))}
              </div>
              <p className="mg-report-caveat">
                FC média não é comparável sem controle de intensidade, terreno e
                contexto.{" "}
                {report.overlapping
                  ? "As janelas se sobrepõem; a comparação não é independente. "
                  : ""}
                {report.caveats.join(" ")}
              </p>
            </div>
            <footer className="mg-form-actions">
              <Button variant="outline" onClick={() => window.print()}>
                Imprimir
              </Button>
              <Button variant="outline" onClick={() => void copyReport()}>
                <Clipboard size={15} />
                {reportCopied ? "Copiado" : "Copiar texto"}
              </Button>
              <Button onClick={() => setReportOpen(false)}>Fechar</Button>
            </footer>
          </div>
        </div>
      )}
    </main>
  );
}
