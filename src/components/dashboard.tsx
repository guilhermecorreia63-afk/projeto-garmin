"use client";

import { useEffect, useRef, useState } from "react";
import {
  Activity as ActivityIcon,
  AlertCircle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Battery,
  Bell,
  Bike,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronRight,
  Clock3,
  Copy,
  Footprints,
  Heart,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Target,
  TrendingUp,
  Watch,
  X,
} from "lucide-react";
import {
  CartesianGrid,
  ComposedChart,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  analyze,
  formatDuration,
  formatPace,
  project,
  weeklyFeedback,
} from "@/lib/metrics";
import type { Activity, Athlete, DashboardData, Health } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { dayKey } from "@/lib/dates";
import Link from "next/link";
import AthleteManager from "./athlete-manager";
import { attendance, whatsappLink } from "@/lib/attendance";
import type { AthleteProfile } from "@/lib/management-types";
import CoachTrainingConsole from "./coach-training";
import GoalManager from "./goal-manager";
import CoachNotifications from "./coach-notifications";
import WorkoutAnalysisLoader from "./workout-analysis-loader";

type Tab = "profile" | "coach" | "outlook";

const number = (value: number | null | undefined, digits = 0) =>
  value == null || !Number.isFinite(value)
    ? "—"
    : value.toLocaleString("pt-BR", {
        maximumFractionDigits: digits,
        minimumFractionDigits: digits,
      });
const dateLabel = (value: string, options?: Intl.DateTimeFormatOptions) => {
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const date = new Date(dateOnly ? `${value}T12:00:00Z` : value);
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat("pt-BR", {
        ...(options ?? { day: "2-digit", month: "short" }),
        timeZone: dateOnly ? "UTC" : "America/Sao_Paulo",
      }).format(date);
};
const activityIcon = (type: string) =>
  /bike|cycling/i.test(type)
    ? Bike
    : /walk|hike/i.test(type)
      ? Footprints
      : ActivityIcon;
const formatMinutesPace = (minutes: number | null | undefined) => {
  if (minutes == null || !Number.isFinite(minutes) || minutes <= 0) return "—";
  const total = Math.round(minutes * 60);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
};
const activityKind = (type: string) => {
  if (/open.?water/i.test(type)) return "Águas Abertas";
  if (/pool.?swim|lap.?swim|swimming|swim/i.test(type)) return "Piscina";
  if (/strength|weight|fitness|training/i.test(type)) return "Força";
  if (/run|running|trail/i.test(type)) return "Corrida";
  return "Outras";
};

function Panel({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return <section className={`panel ${className}`}>{children}</section>;
}

function Metric({
  label,
  value,
  unit,
  note,
  icon: Icon,
}: {
  label: string;
  value: string;
  unit?: string;
  note?: string;
  icon: typeof Heart;
}) {
  return (
    <Panel className="metric-card">
      <div className="metric-top">
        <span>{label}</span>
        <span className="metric-icon">
          <Icon size={17} />
        </span>
      </div>
      <div className="metric-value">
        {value}
        <small>{unit}</small>
      </div>
      {note && <div className="metric-note">{note}</div>}
    </Panel>
  );
}

function EmptyChart({ message }: { message: string }) {
  return (
    <div className="chart-empty">
      <ActivityIcon size={19} />
      <span>{message}</span>
    </div>
  );
}

function HealthCards({ health }: { health: Health[] }) {
  const today = dayKey(new Date());
  const ordered = [...health].sort((a, b) => b.date.localeCompare(a.date));
  const latest = (field: keyof Health) =>
    ordered.find((row) => row[field] !== null && row[field] !== undefined);
  const rhr = latest("rhr"),
    battery = latest("batteryNow") ?? latest("batteryWake"),
    sleep = latest("sleepSeconds") ?? latest("sleepScore"),
    score = latest("sleepScore"),
    steps = latest("steps"),
    stress = latest("stress");
  const measured = (row: Health | undefined) =>
    row
      ? `${row.date === today ? "Hoje" : "Dados de " + dateLabel(row.date)}`
      : undefined;
  const rhrDelta =
    rhr?.rhr != null && rhr.rhr7 != null ? rhr.rhr - rhr.rhr7 : null;
  const cards = [
    {
      title: "FC repouso",
      value: rhr?.rhr,
      unit: "bpm",
      delta: rhr
        ? `${measured(rhr)}${rhr.rhr7 != null ? ` · média 7 d ${number(rhr.rhr7)}${rhrDelta == null ? "" : ` (${rhrDelta > 0 ? "+" : ""}${number(rhrDelta)})`}` : ""}`
        : undefined,
      icon: Heart,
      color: "coral",
    },
    {
      title: "Body Battery",
      value: battery?.batteryNow ?? battery?.batteryWake,
      unit: " pts / 100",
      delta: battery
        ? `${measured(battery)}${battery.batteryWake != null ? ` · ao acordar ${number(battery.batteryWake)}` : ""}${battery.batteryCharged != null ? ` · +${number(battery.batteryCharged)} carregada` : ""}${battery.batteryDrained != null ? ` · −${number(battery.batteryDrained)} usada` : ""}`
        : undefined,
      icon: Battery,
      color: "violet",
    },
    {
      title: "Sono",
      value:
        sleep?.sleepSeconds != null
          ? (sleep.sleepSeconds / 3600).toLocaleString("pt-BR", {
              maximumFractionDigits: 1,
            })
          : null,
      unit: "h",
      delta: sleep
        ? `${measured(sleep)} · Profundo ${sleep.deep == null ? "—" : (sleep.deep / 3600).toFixed(1) + " h"} · REM ${sleep.rem == null ? "—" : (sleep.rem / 3600).toFixed(1) + " h"}`
        : undefined,
      icon: Moon,
      color: "blue",
    },
    {
      title: "Sleep Score",
      value: score?.sleepScore,
      unit: "/100",
      delta: score ? measured(score) : undefined,
      icon: Sparkles,
      color: "violet",
    },
    {
      title: "Passos",
      value: steps?.steps,
      unit: "",
      delta: steps
        ? `${measured(steps)}${steps.dailyStepGoal != null ? ` · meta ${number(steps.dailyStepGoal)}` : ""}${steps.activeSeconds != null ? ` · ${number(steps.activeSeconds / 60)} min ativos` : ""}${steps.activeCalories != null ? ` · ${number(steps.activeCalories)} kcal` : ""}`
        : undefined,
      icon: Footprints,
      color: "lime",
    },
    {
      title: "Estresse",
      value: stress?.stress,
      unit: "/100",
      delta: stress
        ? `${measured(stress)}${stress.maxStress != null ? ` · pico ${number(stress.maxStress)}` : ""}`
        : undefined,
      icon: ActivityIcon,
      color: "orange",
    },
  ];
  return (
    <div className="health-grid">
      {cards.map(({ title, value, unit, delta, icon: Icon, color }) => (
        <div className="health-card" key={title}>
          <div className={`health-icon ${color}`}>
            <Icon size={17} />
          </div>
          <div className="health-title">{title}</div>
          <div className="health-value">
            {typeof value === "string" ? value : number(value)}
            <small>{unit}</small>
          </div>
          <div className="health-delta">{delta ?? "Sem registro"}</div>
        </div>
      ))}
    </div>
  );
}

function SleepChart({ health }: { health: Health[] }) {
  const data = [...health]
    .sort((a, b) => a.date.localeCompare(b.date))
    .filter((row) => row.deep != null || row.light != null || row.rem != null)
    .slice(-14)
    .map((row) => ({
      date: dateLabel(row.date),
      deep: row.deep == null ? null : row.deep / 3600,
      light: row.light == null ? null : row.light / 3600,
      rem: row.rem == null ? null : row.rem / 3600,
    }));
  if (!data.length)
    return <EmptyChart message="Sem dados de estágios do sono" />;
  return (
    <div className="chart-box">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart
          data={data}
          margin={{ top: 8, right: 2, left: -24, bottom: 0 }}
        >
          <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
          <XAxis
            dataKey="date"
            tickLine={false}
            axisLine={false}
            tick={{ fill: "var(--chart-text)", fontSize: 10 }}
          />
          <YAxis
            tickLine={false}
            axisLine={false}
            tick={{ fill: "var(--chart-text)", fontSize: 10 }}
          />
          <Tooltip
            contentStyle={{
              background: "var(--tooltip-bg)",
              border: "1px solid var(--line)",
              borderRadius: 12,
              color: "var(--ink)",
            }}
            formatter={(value, name) => [
              `${number(Number(value), 1)} h`,
              name === "deep" ? "Profundo" : name === "light" ? "Leve" : "REM",
            ]}
          />
          <Line
            type="monotone"
            dataKey="deep"
            stroke="#8271e8"
            strokeWidth={2.5}
            dot={false}
            connectNulls
          />
          <Line
            type="monotone"
            dataKey="light"
            stroke="#60a5fa"
            strokeWidth={2.5}
            dot={false}
            connectNulls
          />
          <Line
            type="monotone"
            dataKey="rem"
            stroke="#45c6b0"
            strokeWidth={2.5}
            dot={false}
            connectNulls
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

function ActivityFeed({
  activities,
  athleteId,
}: {
  activities: Activity[];
  athleteId?: string;
}) {
  const [expanded, setExpanded] = useState<string | null>(null);
  const [filter, setFilter] = useState("Todas");
  const [visible, setVisible] = useState(8);
  const filtered = activities.filter(
    (item) => filter === "Todas" || activityKind(item.type) === filter,
  );
  const filters = ["Todas", "Corrida", "Força", "Águas Abertas", "Piscina"];
  if (!activities.length)
    return (
      <div className="feed-empty">
        <div className="empty-mark">
          <ActivityIcon size={24} />
        </div>
        <strong>Nenhuma atividade ainda</strong>
        <span>Sincronize seu Garmin para ver seu histórico aqui.</span>
      </div>
    );
  return (
    <div className="activity-feed-content">
      <div
        className="activity-filters"
        role="group"
        aria-label="Filtrar atividades"
      >
        {filters.map((item) => (
          <button
            key={item}
            className={filter === item ? "selected" : ""}
            onClick={() => {
              setFilter(item);
              setVisible(8);
            }}
          >
            {item}
          </button>
        ))}
      </div>
      <div className="activity-list">
        {[...filtered]
          .sort((a, b) => b.start.localeCompare(a.start))
          .slice(0, visible)
          .map((activity) => {
            const Icon = activityIcon(activity.type);
            const open = expanded === activity.id;
            const details = (
              [
                [
                  "FC média",
                  activity.averageHR == null ? "" : `${activity.averageHR} bpm`,
                ],
                [
                  "FC máxima",
                  activity.maxHR == null ? "" : `${activity.maxHR} bpm`,
                ],
                [
                  "Ritmo",
                  activity.averageSpeed == null
                    ? ""
                    : /swim/i.test(activity.type)
                      ? `${formatPace(activity.averageSpeed * 10)} /100 m`
                      : `${formatPace(activity.averageSpeed)} /km`,
                ],
                [
                  "Efeito aeróbico",
                  activity.aerobicEffect == null
                    ? ""
                    : number(activity.aerobicEffect, 1),
                ],
                [
                  "Efeito anaeróbico",
                  activity.anaerobicEffect == null
                    ? ""
                    : number(activity.anaerobicEffect, 1),
                ],
                ["Carga", activity.load == null ? "" : number(activity.load)],
                [
                  "Cadência",
                  activity.cadence == null
                    ? ""
                    : `${number(activity.cadence)} spm`,
                ],
                [
                  "Oscilação vertical",
                  activity.verticalOscillation == null
                    ? ""
                    : `${number(activity.verticalOscillation, 1)} cm`,
                ],
                [
                  "Contato com o solo",
                  activity.groundContactTime == null
                    ? ""
                    : `${number(activity.groundContactTime)} ms`,
                ],
                [
                  "Séries × reps",
                  activity.sets == null && activity.reps == null
                    ? ""
                    : `${activity.sets ?? "—"} × ${activity.reps ?? "—"}`,
                ],
              ] satisfies [string, string][]
            ).filter(([, value]) => value);
            return (
              <article className="activity-item" key={activity.id}>
                <button
                  className="activity-row"
                  onClick={() => setExpanded(open ? null : activity.id)}
                  aria-expanded={open}
                >
                  <span className="activity-icon">
                    <Icon size={17} />
                  </span>
                  <span className="activity-main">
                    <strong>
                      {activity.name || activityKind(activity.type)}
                    </strong>
                    <span className="activity-type-badge">
                      {activityKind(activity.type)}
                    </span>
                    <small>
                      {dateLabel(activity.start, {
                        day: "numeric",
                        month: "short",
                        year: "numeric",
                      })}{" "}
                      · {formatDuration(activity.duration)}
                    </small>
                  </span>
                  <span className="activity-distance">
                    {activity.distance > 0 ? (
                      <>
                        {number(activity.distance / 1000, 1)} <small>km</small>
                      </>
                    ) : activity.sets != null ? (
                      <>
                        {number(activity.sets)} <small>séries</small>
                      </>
                    ) : (
                      <small>Sem distância</small>
                    )}
                  </span>
                  <ChevronDown
                    size={16}
                    className={`activity-chevron ${open ? "rotated" : ""}`}
                  />
                </button>
                {open && (
                  <div className="activity-detail">
                    {details.length ? (
                      details.map(([label, value]) => (
                        <div key={label}>
                          <span>{label}</span>
                          <strong>{value}</strong>
                        </div>
                      ))
                    ) : (
                      <span className="muted">
                        Sem métricas adicionais registradas.
                      </span>
                    )}
                    {activity.zones?.some((seconds) => seconds != null) && (
                      <div className="zones-detail">
                        <strong>Tempo por zona</strong>
                        <div className="zone-bars">
                          {Array.from({ length: 5 }, (_, index) => {
                            const seconds = activity.zones[index] ?? null;
                            const max = Math.max(
                              ...activity.zones.filter(
                                (value): value is number => value != null,
                              ),
                            );
                            return (
                              <div className="zone-item" key={index}>
                                <div className="zone-track">
                                  <i
                                    style={{
                                      height: `${seconds == null || seconds <= 0 || max <= 0 ? 0 : Math.max(5, (seconds / max) * 100)}%`,
                                    }}
                                  />
                                </div>
                                <span>Z{index + 1}</span>
                                <small>
                                  {seconds == null
                                    ? "—"
                                    : `${number(seconds)} s`}
                                </small>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                    {activity.blocks?.length > 0 && (
                      <div className="blocks-detail">
                        <span>Blocos</span>
                        {activity.blocks.map((block, index) => (
                          <p key={`${block.label}-${index}`}>
                            <strong>{block.label}</strong>
                            {block.duration != null &&
                              ` · ${formatDuration(block.duration)}`}
                            {block.distance != null &&
                              ` · ${number(block.distance / 1000, 2)} km`}
                            {block.reps != null && ` · ${block.reps} reps`}
                          </p>
                        ))}
                      </div>
                    )}
                  </div>
                )}
                {open && athleteId && (
                  <div className="workout-feed-analysis">
                    <WorkoutAnalysisLoader
                      endpoint={`/api/athletes/${encodeURIComponent(athleteId)}/activities/${encodeURIComponent(activity.id)}/analysis`}
                      refreshEndpoint={
                        activity.sourceProvider !== "strava"
                          ? `/api/athletes/${encodeURIComponent(athleteId)}/activities/${encodeURIComponent(activity.id)}/refresh`
                          : undefined
                      }
                    />
                  </div>
                )}
              </article>
            );
          })}
      </div>
      {filtered.length === 0 ? (
        <p className="feed-filter-empty">Nenhuma atividade nesta modalidade.</p>
      ) : (
        filtered.length > visible && (
          <Button
            variant="outline"
            size="sm"
            className="load-more"
            onClick={() => setVisible((count) => count + 8)}
          >
            Ver mais atividades
          </Button>
        )
      )}
    </div>
  );
}

function FeedbackDialog({
  text,
  onClose,
}: {
  text: string;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const closeButton = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const previousFocus = document.activeElement as HTMLElement | null;
    closeButton.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") close.current();
      if (event.key === "Tab" && dialog.current) {
        const buttons = Array.from(
          dialog.current.querySelectorAll<HTMLElement>("button:not(:disabled)"),
        );
        const first = buttons[0];
        const last = buttons[buttons.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      previousFocus?.focus();
    };
  }, []);
  const copy = async () => {
    try {
      if (navigator.clipboard?.writeText)
        await navigator.clipboard.writeText(text);
      else {
        const area = document.createElement("textarea");
        area.value = text;
        area.style.position = "fixed";
        area.style.opacity = "0";
        document.body.appendChild(area);
        area.select();
        const ok = document.execCommand("copy");
        area.remove();
        if (!ok) throw new Error("copy failed");
      }
      setCopied(true);
      setCopyError(false);
    } catch {
      setCopyError(true);
      setCopied(false);
    }
  };
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        ref={dialog}
        className="feedback-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="feedback-title"
      >
        <div className="modal-head">
          <div>
            <span className="eyebrow">RESUMO SEMANAL</span>
            <h2 id="feedback-title">Seu feedback</h2>
          </div>
          <button
            ref={closeButton}
            className="icon-button"
            onClick={onClose}
            aria-label="Fechar"
          >
            <X size={19} />
          </button>
        </div>
        <p className="feedback-copy" tabIndex={0}>
          {text || "Ainda não há dados suficientes para gerar um resumo."}
        </p>
        {copyError && (
          <p className="copy-error">
            <AlertCircle size={15} /> Não foi possível copiar. Selecione e copie
            o texto manualmente.
          </p>
        )}
        <div className="modal-actions">
          <Button variant="outline" onClick={onClose}>
            Fechar
          </Button>
          <Button onClick={copy}>
            {copied ? (
              <>
                <Check size={16} /> Copiado
              </>
            ) : (
              <>
                <Copy size={16} /> Copiar feedback
              </>
            )}
          </Button>
        </div>
      </section>
    </div>
  );
}

function CoachRoster({
  athletes,
  profiles,
  selectedId,
  onSelect,
}: {
  athletes: Athlete[];
  profiles?: AthleteProfile[];
  selectedId: string;
  onSelect: (athlete: Athlete) => void;
}) {
  const today = dayKey(new Date());
  const ordered = [...athletes].sort((a, b) => Number(a.demo) - Number(b.demo));
  return (
    <Panel className="roster-panel">
      <div className="panel-heading">
        <div>
          <h3>Atletas</h3>
          <p>Panorama simultâneo · alunos reais e demonstração identificada</p>
        </div>
        <span className="roster-count">{athletes.length}</span>
      </div>
      <div className="roster-grid">
        {ordered.map((person) => {
          const metrics = analyze(person);
          const health = person.health.find((row) => row.date === today);
          const profile = profiles?.find((p) => p.id === person.id);
          const missing = profile
            ? attendance(person, profile.schedule).filter(
                (day) => day.status === "falta",
              )
            : [];
          const contact = profile
            ? whatsappLink(
                profile,
                `Olá, ${profile.name.split(" ")[0]}! Senti sua falta em um dos treinos combinados. Como você está? Podemos conversar e ajustar a agenda para a sua rotina.`,
              )
            : null;
          return (
            <article
              className={`roster-card ${selectedId === person.id ? "selected" : ""}`}
              key={person.id}
            >
              <div className="roster-card-top">
                <span className={`roster-avatar ${person.demo ? "demo" : ""}`}>
                  {person.name.slice(0, 1)}
                </span>
                <div className="roster-name">
                  <strong>
                    <Link href={`/alunos/${encodeURIComponent(person.id)}`}>
                      {person.name}
                    </Link>
                  </strong>
                  {person.demo && (
                    <span className="simulated-badge">
                      <span />
                      Simulado
                    </span>
                  )}
                </div>
              </div>
              <p className="roster-profile">
                {person.profile || "Perfil de atleta"}
              </p>
              <div className="roster-metrics">
                <span>
                  <b>{number(metrics.weeklyKm, 1)}</b> km/sem
                </span>
                <span>
                  <b>{health?.rhr == null ? "—" : number(health.rhr)}</b> bpm
                  repouso
                </span>
                <span>
                  <b>
                    {health?.sleepSeconds == null
                      ? "—"
                      : `${number(health.sleepSeconds / 3600, 1)} h`}
                  </b>{" "}
                  sono
                </span>
                <span>
                  <b>{metrics.alerts.length + (missing.length ? 1 : 0)}</b>{" "}
                  alertas
                </span>
              </div>
              {missing.length > 0 && (
                <div className="roster-absence" role="status">
                  <strong>Ausência de Treino</strong>
                  <p>
                    {missing.length} treino(s) prescrito(s) sem atividade
                    correspondente nos últimos 14 dias com cobertura Garmin.
                  </p>
                  {contact ? (
                    <a href={contact} target="_blank" rel="noopener noreferrer">
                      Contato Rápido WhatsApp
                    </a>
                  ) : (
                    <Link href={`/alunos/${encodeURIComponent(person.id)}`}>
                      Cadastrar WhatsApp na ficha
                    </Link>
                  )}
                </div>
              )}
              <Button asChild variant="outline" size="sm">
                <Link href={`/alunos/${encodeURIComponent(person.id)}`}>
                  Abrir ficha individual
                </Link>
              </Button>
              <Button
                variant={selectedId === person.id ? "primary" : "outline"}
                size="sm"
                onClick={() => onSelect(person)}
              >
                {selectedId === person.id ? "Selecionado" : "Ver atleta"}
              </Button>
            </article>
          );
        })}
      </div>
    </Panel>
  );
}

export default function Dashboard({
  initialData,
  coachLogoutEnabled = false,
}: {
  initialData: DashboardData;
  coachLogoutEnabled?: boolean;
}) {
  const [data, setData] = useState(initialData);
  const [tab, setTab] = useState<Tab>("profile");
  const [selectedId, setSelectedId] = useState(
    () =>
      initialData.athletes.find((item) => !item.demo)?.id ??
      initialData.athletes[0]?.id ??
      "",
  );
  const [athleteStatus, setAthleteStatus] = useState<{
    lastSync: string | null;
    syncErrors: string[];
    connected: boolean;
    coverageEnd: string | null;
  } | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState("");
  const [syncError, setSyncError] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [projectionWeeks, setProjectionWeeks] = useState<4 | 8>(8);
  const [theme, setTheme] = useState<"light" | "dark">("light");
  useEffect(() => {
    let saved: string | null = null;
    try {
      saved = localStorage.getItem("coachpulse-theme");
    } catch {
      /* Storage may be unavailable in a private browser. */
    }
    const next = saved === "dark" ? "dark" : "light";
    setTheme(next);
    document.documentElement.dataset.theme = next;
    if (new URLSearchParams(window.location.search).get("tab") === "coach")
      setTab("coach");
  }, []);
  const athlete =
    data.athletes.find((item) => item.id === selectedId) ??
    data.athletes.find((item) => !item.demo) ??
    data.athletes[0];
  const selectedProfile = data.profiles?.find(
    (profile) => profile.id === athlete?.id,
  );
  useEffect(() => {
    if (!athlete) return;
    let active = true;
    fetch(`/api/athletes/${encodeURIComponent(athlete.id)}/status`, {
      cache: "no-store",
    })
      .then(async (response) => {
        if (!response.ok) return null;
        return response.json();
      })
      .then((status) => {
        if (active && status) setAthleteStatus(status);
      })
      .catch(() => {
        if (active) setAthleteStatus(null);
      });
    return () => {
      active = false;
    };
  }, [athlete?.id]);
  const stats = athlete ? analyze(athlete) : null;
  const projection = athlete ? project(athlete, projectionWeeks) : [];
  const demo = !!athlete?.demo;
  const lastSync =
    athleteStatus?.lastSync ??
    (athlete?.id === "guilherme" ? data.lastSync : null);
  const connected =
    selectedProfile?.connected ??
    (athlete?.id === "guilherme" ? data.configured : false);
  const lastUpdated = lastSync
    ? dateLabel(lastSync, {
        day: "numeric",
        month: "long",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "Ainda não sincronizado";

  const switchTab = (next: Tab) => {
    setTab(next);
    setMenuOpen(false);
  };
  const toggleTheme = () => {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem("coachpulse-theme", next);
    } catch {
      /* Theme still works for this page. */
    }
  };
  const refreshData = async () => {
    try {
      const response = await fetch("/api/dashboard", { cache: "no-store" });
      if (!response.ok)
        throw new Error(
          "Perfil salvo, mas o painel não pôde ser atualizado. Recarregue a página.",
        );
      setData((await response.json()) as DashboardData);
    } catch (error) {
      setSyncError(
        error instanceof Error
          ? error.message
          : "Não foi possível atualizar o painel.",
      );
    }
  };
  const sync = async () => {
    setSyncing(true);
    setSyncMessage("");
    setSyncError("");
    try {
      if (!athlete || athlete.demo)
        throw new Error(
          "Perfis simulados não consultam a Garmin. Abra a ficha de um aluno real.",
        );
      const response = await fetch(
        `/api/athletes/${encodeURIComponent(athlete.id)}/sync`,
        { method: "POST" },
      );
      const result = (await response.json()) as { error?: string };
      if (!response.ok || result.error)
        throw new Error(
          result.error || "Não foi possível sincronizar o Garmin.",
        );
      const refreshed = await fetch("/api/dashboard", { cache: "no-store" });
      if (!refreshed.ok)
        throw new Error(
          "Sincronizou, mas não foi possível atualizar o painel.",
        );
      const next = (await refreshed.json()) as DashboardData;
      setData(next);
      setSyncMessage("Dados Garmin atualizados.");
    } catch (error) {
      setSyncError(
        error instanceof Error
          ? error.message
          : "Erro inesperado ao sincronizar.",
      );
    } finally {
      setSyncing(false);
    }
  };

  const sections: { id: Tab; label: string; icon: typeof LayoutDashboard }[] = [
    { id: "profile", label: "Meu perfil", icon: LayoutDashboard },
    { id: "coach", label: "Treinador", icon: Target },
    { id: "outlook", label: "Perspectivas", icon: TrendingUp },
  ];

  return (
    <div className="cp-shell">
      <aside className={`sidebar ${menuOpen ? "sidebar-open" : ""}`}>
        <a className="brand" href="#inicio" aria-label="CoachPulse início">
          <span className="brand-mark">
            <ActivityIcon size={21} strokeWidth={2.5} />
          </span>
          <span>
            coach<span>pulse</span>
            <small>GARMIN TRAINING</small>
          </span>
        </a>
        <div className="sidebar-label">WORKSPACE</div>
        <nav className="side-nav" aria-label="Navegação principal">
          {sections.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              className={`nav-link ${tab === id ? "active" : ""}`}
              onClick={() => switchTab(id)}
            >
              <Icon size={18} />
              <span>{label}</span>
              {tab === id && <span className="nav-indicator" />}
            </button>
          ))}
        </nav>
        <div className="sidebar-spacer" />
        <div className="device-card">
          <div className="device-top">
            <span className="device-icon">
              <Watch size={17} />
            </span>
            <span className="device-status">
              <i /> Conexão Garmin
            </span>
          </div>
          <strong>
            {athlete?.demo
              ? "Perfil simulado"
              : connected
                ? "Conta conectada"
                : "Aguardando configuração"}
          </strong>
          <small>
            {athlete?.demo
              ? "Dados de demonstração"
              : connected
                ? `Atualizado ${lastUpdated}`
                : "Configure sua chave de API"}
          </small>
        </div>
        <div className="sidebar-footer">
          <span className="avatar">
            {athlete?.name.trim().charAt(0).toUpperCase() ?? "A"}
          </span>
          <span className="user-label">
            <strong>{athlete?.name ?? "Atleta"}</strong>
            <small>{athlete?.profile ?? "Perfil"}</small>
          </span>
          <ChevronDown size={15} />
        </div>
        <p className="disclaimer">
          CoachPulse é uma ferramenta independente e não é afiliada à Garmin.
        </p>
      </aside>
      <main className="main-area" id="inicio">
        <header className="topbar">
          <button
            className="mobile-menu icon-button"
            onClick={() => setMenuOpen(!menuOpen)}
            aria-label="Abrir menu"
          >
            {menuOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
          <div className="breadcrumb">
            <span>Workspace</span>
            <ChevronRight size={14} />
            <strong>{sections.find((item) => item.id === tab)?.label}</strong>
          </div>
          <div className="top-actions">
            <span className="sync-date">
              <span className="live-dot" />
              {lastUpdated}
            </span>
            <button
              className="icon-button theme-toggle"
              onClick={toggleTheme}
              aria-label={`Ativar tema ${theme === "dark" ? "claro" : "escuro"}`}
              title={`Ativar tema ${theme === "dark" ? "claro" : "escuro"}`}
            >
              {theme === "dark" ? <Sparkles size={17} /> : <Moon size={17} />}
            </button>
            <button
              className="icon-button notification-button"
              aria-label="Notificações"
              onClick={() => {
                if (tab === "profile" && (stats?.alerts.length ?? 0) > 0)
                  document
                    .getElementById("training-alerts")
                    ?.scrollIntoView({ behavior: "smooth", block: "center" });
                else switchTab("coach");
              }}
            >
              <Bell size={18} />
              {(stats?.alerts.length ?? 0) > 0 && <i />}
            </button>
            <Button className="sync-button" onClick={sync} disabled={syncing}>
              <RefreshCw size={15} className={syncing ? "spin" : ""} />
              {syncing ? "Sincronizando" : "Sincronizar Garmin"}
            </Button>
            {coachLogoutEnabled && (
              <button
                className="coach-logout-button"
                onClick={async () => {
                  await fetch("/api/auth/logout", { method: "POST" });
                  window.location.replace("/login");
                }}
              >
                <LogOut size={15} />
                Sair
              </button>
            )}
          </div>
        </header>
        <div className="page-content">
          <div className="page-heading">
            <div>
              <div className="eyebrow">SEU ESPAÇO DE PERFORMANCE</div>
              <h1>
                {tab === "profile" ? (
                  <>
                    Olá, {athlete?.name.split(" ")[0] ?? "Atleta"}
                    <span className="wave">.</span>
                  </>
                ) : tab === "coach" ? (
                  "Seu treinador"
                ) : (
                  "Perspectivas"
                )}
              </h1>
              <p>
                {tab === "profile"
                  ? "Consistência hoje. Evolução amanhã."
                  : tab === "coach"
                    ? "Treino com contexto, progresso com propósito."
                    : "Uma direção para as próximas semanas."}
              </p>
            </div>
            <div className="heading-tools">
              {
                <label className="athlete-select">
                  <span>
                    {tab === "profile"
                      ? "Perfil"
                      : tab === "coach"
                        ? "Atleta"
                        : "Projetar"}
                  </span>
                  <select
                    value={athlete?.id ?? ""}
                    onChange={(event) => setSelectedId(event.target.value)}
                    aria-label="Selecionar atleta"
                  >
                    {data.athletes.map((person) => (
                      <option value={person.id} key={person.id}>
                        {person.name}
                        {person.demo ? " · Simulado" : ""}
                      </option>
                    ))}
                  </select>
                  <ChevronDown size={15} />
                </label>
              }
              {demo && (
                <span className="simulated-badge">
                  <span />
                  Simulado
                </span>
              )}
            </div>
          </div>
          {!connected && !athlete?.demo && (
            <div className="config-banner">
              <span className="config-icon">
                <AlertCircle size={19} />
              </span>
              <div>
                <strong>Conecte sua conta Garmin</strong>
                <p>
                  Cadastre ou atualize a chave Garmin diretamente na ficha do
                  aluno, sem alterar arquivos de ambiente.
                  <button onClick={() => switchTab("coach")}>
                    {" "}
                    Abrir gestão de alunos
                  </button>
                </p>
              </div>
            </div>
          )}
          {syncError && (
            <div className="notice error-notice" role="alert">
              <AlertCircle size={17} />
              <span>{syncError}</span>
              <button onClick={() => setSyncError("")} aria-label="Dispensar">
                <X size={16} />
              </button>
            </div>
          )}
          {syncMessage && (
            <div className="notice success-notice" role="status">
              <Check size={17} />
              <span>{syncMessage}</span>
            </div>
          )}
          {(
            athleteStatus?.syncErrors ??
            (athlete?.id === "guilherme" ? data.syncErrors : [])
          )?.length > 0 && (
            <div className="notice error-notice">
              <ShieldAlert size={17} />
              <span>
                {(athleteStatus?.syncErrors ?? data.syncErrors).join(" · ")}
              </span>
            </div>
          )}
          {!athlete ? (
            <div className="no-athlete">
              <div className="empty-mark">
                <ActivityIcon size={24} />
              </div>
              <h2>Seu espaço começa com uma atividade</h2>
              <p>
                Conecte sua conta Garmin para começar a acompanhar seus dados.
                Nenhum dado foi inventado para o perfil real.
              </p>
              <Button onClick={sync} disabled={syncing}>
                <RefreshCw size={15} className={syncing ? "spin" : ""} />
                {syncing ? "Sincronizando" : "Sincronizar Garmin"}
              </Button>
            </div>
          ) : (
            <>
              {tab === "profile" && (
                <>
                  <div className="metrics-grid">
                    <Metric
                      label="Volume semanal"
                      value={number(stats?.weeklyKm, 1)}
                      unit="km"
                      note="Últimos 7 dias · corrida"
                      icon={ActivityIcon}
                    />
                    <Metric
                      label="Carga aguda : crônica"
                      value={stats?.acwr == null ? "—" : number(stats.acwr, 2)}
                      note={
                        stats?.loadBasis
                          ? `Base: ${stats.loadBasis}`
                          : "Carga de treino"
                      }
                      icon={Heart}
                    />
                    <Metric
                      label="Consistência"
                      value={number(stats?.consistency)}
                      unit="%"
                      note="Semanas ativas nas últimas 4"
                      icon={CalendarDays}
                    />
                    <Metric
                      label="Tempo total"
                      value={formatDuration(stats?.totalSeconds ?? 0)}
                      note={
                        stats?.volumeChange == null
                          ? "No período analisado"
                          : `${stats.volumeChange > 0 ? "+" : ""}${number(stats.volumeChange, 1)}% vs. semana anterior`
                      }
                      icon={Clock3}
                    />
                  </div>
                  <div className="section-heading">
                    <div>
                      <div className="eyebrow">PRONTIDÃO & RECUPERAÇÃO</div>
                      <h2>Sinais do seu corpo</h2>
                    </div>
                    <span className="section-caption">
                      {athleteStatus?.coverageEnd ||
                      (athlete?.id === "guilherme" && data.coverageEnd)
                        ? `Atualizado ${dateLabel(athleteStatus?.coverageEnd ?? data.coverageEnd!)}`
                        : "Dados Garmin"}
                    </span>
                  </div>
                  <HealthCards health={athlete.health} />
                  <div className="charts-grid">
                    <Panel>
                      <div className="panel-heading">
                        <div>
                          <h3>Volume de treino</h3>
                          <p>Distância por semana · últimos períodos</p>
                        </div>
                        <span className="chart-legend">
                          <i className="legend-lime" />
                          km
                        </span>
                      </div>
                      {stats?.weekly.some((week) => week.km > 0) ? (
                        <div className="chart-box">
                          <ResponsiveContainer width="100%" height="100%">
                            <ComposedChart
                              data={stats.weekly}
                              margin={{
                                top: 12,
                                right: 4,
                                left: -20,
                                bottom: 0,
                              }}
                            >
                              <CartesianGrid
                                stroke="var(--chart-grid)"
                                vertical={false}
                              />
                              <XAxis
                                dataKey="week"
                                tickLine={false}
                                axisLine={false}
                                tick={{
                                  fill: "var(--chart-text)",
                                  fontSize: 10,
                                }}
                              />
                              <YAxis
                                tickLine={false}
                                axisLine={false}
                                tick={{
                                  fill: "var(--chart-text)",
                                  fontSize: 10,
                                }}
                              />
                              <Tooltip
                                contentStyle={{
                                  background: "var(--tooltip-bg)",
                                  border: "1px solid var(--line)",
                                  borderRadius: 12,
                                  color: "var(--ink)",
                                }}
                                formatter={(value) => [
                                  `${number(Number(value), 1)} km`,
                                  "Volume",
                                ]}
                              />
                              <Line
                                type="monotone"
                                dataKey="km"
                                stroke="#a7dc36"
                                strokeWidth={3}
                                dot={{ r: 3, fill: "#a7dc36", strokeWidth: 0 }}
                                activeDot={{ r: 5 }}
                              />
                            </ComposedChart>
                          </ResponsiveContainer>
                        </div>
                      ) : (
                        <EmptyChart message="Sem volume semanal disponível" />
                      )}
                    </Panel>
                    <Panel>
                      <div className="panel-heading">
                        <div>
                          <h3>Ritmo × frequência cardíaca</h3>
                          <p>Eficiência nas atividades recentes</p>
                        </div>
                        <span className="chart-legend">
                          <i className="legend-violet" />
                          Atividades
                        </span>
                      </div>
                      {stats?.efficiency.length ? (
                        <div className="chart-box">
                          <ResponsiveContainer width="100%" height="100%">
                            <ScatterChart
                              margin={{
                                top: 12,
                                right: 8,
                                left: 0,
                                bottom: 0,
                              }}
                            >
                              <CartesianGrid stroke="var(--chart-grid)" />
                              <XAxis
                                type="number"
                                dataKey="pace"
                                name="Ritmo"
                                domain={["dataMin - 0.3", "dataMax + 0.3"]}
                                tickFormatter={(value) =>
                                  formatMinutesPace(Number(value))
                                }
                                tickLine={false}
                                axisLine={false}
                                tick={{
                                  fill: "var(--chart-text)",
                                  fontSize: 10,
                                }}
                              />
                              <YAxis
                                type="number"
                                dataKey="hr"
                                name="FC"
                                unit=" bpm"
                                width={66}
                                domain={["dataMin - 10", "dataMax + 10"]}
                                tickLine={false}
                                axisLine={false}
                                tick={{
                                  fill: "var(--chart-text)",
                                  fontSize: 10,
                                }}
                              />
                              <Tooltip
                                cursor={{ strokeDasharray: "3 3" }}
                                contentStyle={{
                                  background: "var(--tooltip-bg)",
                                  border: "1px solid var(--line)",
                                  borderRadius: 12,
                                  color: "var(--ink)",
                                }}
                                formatter={(value, name) => [
                                  name === "Ritmo"
                                    ? `${formatMinutesPace(Number(value))} /km`
                                    : `${value} bpm`,
                                  name,
                                ]}
                                labelFormatter={(_, payload) =>
                                  payload?.[0]?.payload?.date ?? "Atividade"
                                }
                              />
                              <Scatter data={stats.efficiency} fill="#8875e8" />
                            </ScatterChart>
                          </ResponsiveContainer>
                        </div>
                      ) : (
                        <EmptyChart message="Sem atividades com ritmo e FC" />
                      )}
                    </Panel>
                  </div>
                  <div className="charts-grid lower-grid">
                    <Panel>
                      <div className="panel-heading">
                        <div>
                          <h3>Estágios do sono</h3>
                          <p>Horas por noite · registros recentes</p>
                        </div>
                        <span className="chart-legend sleep-legend">
                          <i className="legend-violet" />
                          Profundo <i className="legend-blue" />
                          Leve <i className="legend-teal" />
                          REM
                        </span>
                      </div>
                      <SleepChart health={athlete.health} />
                    </Panel>
                    <Panel className="alerts-panel">
                      <div className="panel-heading">
                        <div>
                          <h3>Fique de olho</h3>
                          <p>Leituras heurísticas do seu treino</p>
                        </div>
                        <span className="alert-count">
                          {stats?.alerts.length ?? 0}
                        </span>
                      </div>
                      {stats?.alerts.length ? (
                        <div className="alerts-list" id="training-alerts">
                          {stats.alerts.slice(0, 4).map((alert, index) => (
                            <div
                              className={`alert-row ${alert.severity}`}
                              key={`${alert.title}-${index}`}
                            >
                              <span className="alert-icon">
                                <AlertCircle size={16} />
                              </span>
                              <div>
                                <strong>{alert.title}</strong>
                                <p>{alert.detail}</p>
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="all-clear">
                          <span>
                            <Check size={17} />
                          </span>
                          <div>
                            <strong>Sem sinais de atenção</strong>
                            <p>Continue acompanhando sua rotina.</p>
                          </div>
                        </div>
                      )}
                      <p className="heuristic-note">
                        Indicadores heurísticos para contexto. Não são
                        diagnóstico nem previsão de lesão.
                      </p>
                    </Panel>
                  </div>
                  <div className="section-heading feed-heading">
                    <div>
                      <div className="eyebrow">HISTÓRICO</div>
                      <h2>Atividades recentes</h2>
                    </div>
                    <button
                      className="text-link"
                      onClick={() => switchTab("coach")}
                    >
                      Ver como treinador <ArrowRight size={15} />
                    </button>
                  </div>
                  <Panel className="feed-panel">
                    <ActivityFeed
                      activities={athlete.activities}
                      athleteId={athlete.demo ? undefined : athlete.id}
                    />
                  </Panel>
                  <div className="feedback-strip">
                    <span className="feedback-spark">
                      <Sparkles size={19} />
                    </span>
                    <div>
                      <strong>Uma semana de cada vez.</strong>
                      <p>{weeklyFeedback(athlete)}</p>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setFeedbackOpen(true)}
                    >
                      Ver feedback <ArrowRight size={14} />
                    </Button>
                  </div>
                </>
              )}
              {tab === "coach" && (
                <>
                  <AthleteManager onChanged={() => void refreshData()} />
                  <CoachNotifications />
                  <GoalManager />
                  <CoachTrainingConsole />
                  <CoachRoster
                    athletes={data.athletes}
                    profiles={data.profiles}
                    selectedId={athlete.id}
                    onSelect={(person) => {
                      setSelectedId(person.id);
                      switchTab("profile");
                    }}
                  />
                  <div className="coach-banner">
                    <div className="coach-orbit orbit-one" />
                    <div className="coach-orbit orbit-two" />
                    <div className="coach-banner-content">
                      <span className="coach-mark">
                        <Target size={21} />
                      </span>
                      <div>
                        <span className="eyebrow">TREINO COM CONTEXTO</span>
                        <h2>
                          {athlete.name}
                          {demo && (
                            <span className="simulated-badge">
                              <span />
                              Simulado
                            </span>
                          )}
                        </h2>
                        <p>
                          {athlete.profile ||
                            (demo
                              ? "Perfil demonstrativo"
                              : "Seu perfil de treino")}
                        </p>
                      </div>
                    </div>
                    <div className="coach-banner-stat">
                      <span>KM / SEMANA</span>
                      <strong>{number(stats?.weeklyKm, 1)}</strong>
                      <small>volume recente</small>
                    </div>
                  </div>
                  <div className="section-heading coach-section">
                    <div>
                      <div className="eyebrow">VISÃO DO TREINADOR</div>
                      <h2>Treinar com intenção</h2>
                    </div>
                    <Button
                      variant="outline"
                      onClick={() => setFeedbackOpen(true)}
                    >
                      <Sparkles size={15} />
                      Feedback semanal
                    </Button>
                  </div>
                  <div className="metrics-grid">
                    <Metric
                      label="Volume semanal"
                      value={number(stats?.weeklyKm, 1)}
                      unit="km"
                      note="Janela recente"
                      icon={ActivityIcon}
                    />
                    <Metric
                      label="Carga aguda : crônica"
                      value={stats?.acwr == null ? "—" : number(stats.acwr, 2)}
                      note="Relação de cargas"
                      icon={Heart}
                    />
                    <Metric
                      label="Consistência"
                      value={number(stats?.consistency)}
                      unit="%"
                      note="Regularidade observada"
                      icon={CalendarDays}
                    />
                    <Metric
                      label="Tempo acumulado"
                      value={formatDuration(stats?.totalSeconds ?? 0)}
                      note="Histórico disponível"
                      icon={Clock3}
                    />
                  </div>
                  <div className="charts-grid">
                    <Panel>
                      <div className="panel-heading">
                        <div>
                          <h3>Carga ao longo das semanas</h3>
                          <p>Distância registrada, sem extrapolações</p>
                        </div>
                        <span className="chart-legend">
                          <i className="legend-lime" />
                          km
                        </span>
                      </div>
                      {stats?.weekly.some((week) => week.km > 0) ? (
                        <div className="chart-box">
                          <ResponsiveContainer width="100%" height="100%">
                            <LineChart
                              data={stats.weekly}
                              margin={{
                                top: 12,
                                right: 4,
                                left: -20,
                                bottom: 0,
                              }}
                            >
                              <CartesianGrid
                                stroke="var(--chart-grid)"
                                vertical={false}
                              />
                              <XAxis
                                dataKey="week"
                                tickLine={false}
                                axisLine={false}
                                tick={{
                                  fill: "var(--chart-text)",
                                  fontSize: 10,
                                }}
                              />
                              <YAxis
                                tickLine={false}
                                axisLine={false}
                                tick={{
                                  fill: "var(--chart-text)",
                                  fontSize: 10,
                                }}
                              />
                              <Tooltip
                                contentStyle={{
                                  background: "var(--tooltip-bg)",
                                  border: "1px solid var(--line)",
                                  borderRadius: 12,
                                  color: "var(--ink)",
                                }}
                                formatter={(value) => [
                                  `${number(Number(value), 1)} km`,
                                  "Volume",
                                ]}
                              />
                              <Line
                                type="monotone"
                                dataKey="km"
                                stroke="#a7dc36"
                                strokeWidth={3}
                                dot={false}
                                activeDot={{ r: 5 }}
                              />
                            </LineChart>
                          </ResponsiveContainer>
                        </div>
                      ) : (
                        <EmptyChart message="Sem dados para analisar" />
                      )}
                    </Panel>
                    <Panel>
                      <div className="panel-heading">
                        <div>
                          <h3>Sinais de atenção</h3>
                          <p>Heurísticas, não previsões clínicas</p>
                        </div>
                        <span className="alert-count">
                          {stats?.alerts.length ?? 0}
                        </span>
                      </div>
                      {stats?.alerts.length ? (
                        <div className="alerts-list" id="training-alerts">
                          {stats.alerts.map((alert, i) => (
                            <div
                              className={`alert-row ${alert.severity}`}
                              key={`${alert.title}-${i}`}
                            >
                              <span className="alert-icon">
                                <AlertCircle size={16} />
                              </span>
                              <div>
                                <strong>{alert.title}</strong>
                                <p>{alert.detail}</p>
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="all-clear">
                          <span>
                            <Check size={17} />
                          </span>
                          <div>
                            <strong>Nenhum alerta agora</strong>
                            <p>
                              Sem ocorrências heurísticas nos dados disponíveis.
                            </p>
                          </div>
                        </div>
                      )}
                      <p className="heuristic-note">
                        Não substitui avaliação profissional, diagnóstico ou
                        previsão de lesão.
                      </p>
                    </Panel>
                  </div>
                  <div className="section-heading feed-heading">
                    <div>
                      <div className="eyebrow">SESSÕES</div>
                      <h2>Treinos registrados</h2>
                    </div>
                    <span className="section-caption">
                      {athlete.activities.length} atividades
                    </span>
                  </div>
                  <Panel className="feed-panel">
                    <ActivityFeed
                      activities={athlete.activities}
                      athleteId={athlete.demo ? undefined : athlete.id}
                    />
                  </Panel>
                </>
              )}
              {tab === "outlook" && (
                <>
                  <div className="outlook-banner">
                    <div>
                      <span className="eyebrow">PROJEÇÃO DE VOLUME</span>
                      <h2>O progresso tem ritmo próprio.</h2>
                      <p>
                        Uma estimativa visual baseada no histórico recente, não
                        uma promessa de resultado.
                      </p>
                    </div>
                    <div className="outlook-symbol">
                      <TrendingUp size={34} />
                    </div>
                  </div>
                  <div className="projection-grid">
                    <Panel className="projection-panel">
                      <div className="panel-heading">
                        <div>
                          <h3>Volume & ritmo estimados</h3>
                          <p>
                            {projectionWeeks} semanas · dois eixos independentes
                          </p>
                        </div>
                        <div className="projection-controls">
                          <div
                            className="range-toggle"
                            role="group"
                            aria-label="Duração da projeção"
                          >
                            {([4, 8] as const).map((weeks) => (
                              <button
                                key={weeks}
                                className={
                                  projectionWeeks === weeks ? "selected" : ""
                                }
                                onClick={() => setProjectionWeeks(weeks)}
                              >
                                {weeks} sem.
                              </button>
                            ))}
                          </div>
                          <span className="projection-tag">
                            <Sparkles size={13} />
                            Hipótese
                          </span>
                        </div>
                      </div>
                      {projection.some((point) => point.volume > 0) ? (
                        <div className="projection-chart">
                          <ResponsiveContainer width="100%" height="100%">
                            <ComposedChart
                              data={projection}
                              margin={{
                                top: 18,
                                right: 14,
                                left: -17,
                                bottom: 4,
                              }}
                            >
                              <CartesianGrid
                                stroke="var(--chart-grid)"
                                vertical={false}
                              />
                              <XAxis
                                dataKey="week"
                                tickLine={false}
                                axisLine={false}
                                tick={{
                                  fill: "var(--chart-text)",
                                  fontSize: 10,
                                }}
                              />
                              <YAxis
                                yAxisId="volume"
                                tickLine={false}
                                axisLine={false}
                                tick={{
                                  fill: "var(--chart-text)",
                                  fontSize: 10,
                                }}
                                label={{
                                  value: "Volume (km)",
                                  angle: -90,
                                  position: "insideLeft",
                                  fill: "var(--chart-text)",
                                  fontSize: 10,
                                }}
                              />
                              <YAxis
                                yAxisId="pace"
                                orientation="right"
                                tickLine={false}
                                axisLine={false}
                                tickFormatter={(value) =>
                                  formatMinutesPace(Number(value))
                                }
                                tick={{
                                  fill: "var(--chart-text)",
                                  fontSize: 10,
                                }}
                                label={{
                                  value: "Ritmo (min/km)",
                                  angle: 90,
                                  position: "insideRight",
                                  fill: "var(--chart-text)",
                                  fontSize: 10,
                                }}
                              />
                              <Tooltip
                                contentStyle={{
                                  background: "var(--tooltip-bg)",
                                  border: "1px solid var(--line)",
                                  borderRadius: 12,
                                  color: "var(--ink)",
                                }}
                                formatter={(value, name) => [
                                  name === "Volume"
                                    ? `${number(Number(value), 1)} km`
                                    : `${formatMinutesPace(Number(value))} /km`,
                                  name,
                                ]}
                              />
                              <ReferenceLine
                                yAxisId="volume"
                                y={stats?.weeklyKm ?? 0}
                                stroke="#a7dc36"
                                strokeDasharray="4 5"
                                strokeOpacity={0.45}
                              />
                              <Line
                                yAxisId="volume"
                                type="monotone"
                                dataKey="volume"
                                name="Volume"
                                stroke="#a7dc36"
                                strokeWidth={3}
                                dot={{ r: 3, fill: "#a7dc36", strokeWidth: 0 }}
                              />
                              <Line
                                yAxisId="pace"
                                type="monotone"
                                dataKey="pace"
                                name="Ritmo"
                                stroke="#8875e8"
                                strokeWidth={2.5}
                                strokeDasharray="6 4"
                                dot={{ r: 3, fill: "#8875e8", strokeWidth: 0 }}
                                connectNulls
                              />
                            </ComposedChart>
                          </ResponsiveContainer>
                        </div>
                      ) : (
                        <EmptyChart message="Sem histórico de corrida para projetar" />
                      )}
                      <div className="projection-legend">
                        <span>
                          <i className="legend-lime" />
                          Volume (km)
                        </span>
                        <span>
                          <i className="legend-violet" />
                          Ritmo (min/km)
                        </span>
                      </div>
                      <p className="projection-assumption">
                        Se a consistência observada for ≥75%, o cenário
                        acrescenta 2% ao volume semanal a cada semana. O ritmo
                        permanece constante como referência, sem pressupor
                        melhora. Volume semanal agregado: não é um plano diário.
                      </p>
                    </Panel>
                    <div className="projection-aside">
                      <Panel className="projection-insight">
                        <span className="insight-icon">
                          <Sparkles size={18} />
                        </span>
                        <span className="eyebrow">LEITURA DO HISTÓRICO</span>
                        <h3>
                          {stats?.volumeChange == null
                            ? "Construindo sua linha de base"
                            : stats.volumeChange > 0
                              ? "Volume em evolução"
                              : "Ritmo consistente"}
                        </h3>
                        <p>{weeklyFeedback(athlete)}</p>
                        <div className="insight-divider" />
                        <div className="insight-meta">
                          <span>
                            <CalendarDays size={15} />
                            Próximas {projectionWeeks} semanas
                          </span>
                          <span>
                            <ActivityIcon size={15} />
                            Baseado nos seus dados
                          </span>
                        </div>
                      </Panel>
                      <div className="projection-warning">
                        <ShieldAlert size={17} />
                        <p>
                          Projeções baseadas em tendências passadas e hipóteses
                          simplificadoras. Não são garantia de performance nem
                          previsão de saúde ou lesão.
                        </p>
                      </div>
                      <Button
                        className="full-button"
                        variant="outline"
                        onClick={() => setTab("coach")}
                      >
                        Abrir visão do treinador <ArrowRight size={15} />
                      </Button>
                    </div>
                  </div>
                  <div className="outlook-footnote">
                    <ArrowUpRight size={15} />
                    <span>
                      Estimativas são indicativas e dependem da qualidade e
                      quantidade do histórico disponível.
                    </span>
                    <span className="outlook-footnote-last">
                      <ArrowDownRight size={15} />
                      Sem previsão de lesões
                    </span>
                  </div>
                </>
              )}
            </>
          )}
        </div>
        <footer className="page-footer">
          <span>
            COACHPULSE <i /> GARMIN CONNECT
          </span>
          <span>Dados de treino para decisões mais conscientes.</span>
        </footer>
      </main>
      {feedbackOpen && athlete && (
        <FeedbackDialog
          text={weeklyFeedback(athlete)}
          onClose={() => setFeedbackOpen(false)}
        />
      )}
    </div>
  );
}
