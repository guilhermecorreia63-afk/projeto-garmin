"use client";

import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { defaultSchedule } from "@/lib/attendance";
import { dayKey } from "@/lib/dates";
import {
  modalities,
  type AthleteInput,
  type AthleteProfile,
  type Schedule,
  type TrainingPlan,
} from "@/lib/management-types";

type Props = {
  profile?: AthleteProfile;
  onClose: () => void;
  onSaved: () => void;
};
const levels: AthleteInput["level"][] = [
  "Iniciante",
  "Intermediário",
  "Avançado",
];
const weekdays = [
  "Segunda",
  "Terça",
  "Quarta",
  "Quinta",
  "Sexta",
  "Sábado",
  "Domingo",
];
const today = () => dayKey(new Date());
const toPace = (pace: number | null) => {
  if (pace == null) return "";
  const seconds = Math.round(pace * 60);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
};
const fromPace = (value: string) => {
  const match = /^(\d{1,2}):([0-5]\d)$/.exec(value.trim());
  return match ? Number(match[1]) + Number(match[2]) / 60 : null;
};
const blankPlan = (): TrainingPlan => ({
  modality: "Descanso",
  distanceKm: null,
  durationMinutes: null,
});

export default function AthleteForm({ profile, onClose, onSaved }: Props) {
  const [name, setName] = useState(profile?.name ?? "");
  const [email, setEmail] = useState(profile?.email ?? "");
  const [whatsapp, setWhatsapp] = useState(profile?.whatsapp ?? "");
  const [level, setLevel] = useState<AthleteInput["level"]>(
    profile?.level ?? "Iniciante",
  );
  const [raceName, setRaceName] = useState(profile?.raceName ?? "");
  const [raceDate, setRaceDate] = useState(profile?.raceDate ?? "");
  const [raceDistance, setRaceDistance] = useState(
    profile?.raceDistanceKm?.toString() ?? "",
  );
  const [racePace, setRacePace] = useState(toPace(profile?.racePace ?? null));
  const [coachNotes, setCoachNotes] = useState(profile?.coachNotes ?? "");
  const [apiKey, setApiKey] = useState("");
  const [clearApiKey, setClearApiKey] = useState(false);
  const [schedule, setSchedule] = useState<Schedule>(() =>
    profile
      ? {
          ...profile.schedule,
          week: { ...profile.schedule.week },
          exceptions: { ...profile.schedule.exceptions },
        }
      : defaultSchedule(today()),
  );
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const dialog = useRef<HTMLDivElement>(null);
  const first = useRef<HTMLInputElement>(null);

  useEffect(() => {
    first.current?.focus();
  }, []);
  function keydown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") onClose();
    if (event.key !== "Tab" || !dialog.current) return;
    const items = [
      ...dialog.current.querySelectorAll<HTMLElement>(
        "button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href]",
      ),
    ];
    if (!items.length) return;
    const firstItem = items[0],
      lastItem = items[items.length - 1];
    if (event.shiftKey && document.activeElement === firstItem) {
      event.preventDefault();
      lastItem.focus();
    } else if (!event.shiftKey && document.activeElement === lastItem) {
      event.preventDefault();
      firstItem.focus();
    }
  }
  function updatePlan(day: string, part: Partial<TrainingPlan>) {
    setSchedule((current) => ({
      ...current,
      week: {
        ...current.week,
        [day]: { ...(current.week[day] ?? blankPlan()), ...part },
      },
    }));
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    setBusy(true);
    const body: AthleteInput = {
      name: name.trim(),
      email: email.trim(),
      whatsapp: whatsapp.trim(),
      level,
      schedule: {
        ...schedule,
        effectiveFrom: profile?.schedule.effectiveFrom ?? today(),
      },
      raceName: raceName.trim(),
      raceDate: raceDate || null,
      raceDistanceKm: raceDistance ? Number(raceDistance) : null,
      racePace: racePace ? fromPace(racePace) : null,
      coachNotes: coachNotes.trim(),
      ...(!clearApiKey && apiKey ? { apiKey } : {}),
      ...(clearApiKey ? { clearApiKey: true } : {}),
    };
    try {
      const response = await fetch(
        profile
          ? `/api/athletes/${encodeURIComponent(profile.id)}`
          : "/api/athletes",
        {
          method: profile ? "PUT" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
      );
      const result = await response.json().catch(() => null);
      if (!response.ok) {
        const details = result?.error;
        setError(
          typeof details === "string"
            ? details
            : Array.isArray(details)
              ? details
                  .map((item: { message?: string }) => item.message)
                  .filter(Boolean)
                  .join(" ")
              : "Não foi possível salvar o perfil. Confira os campos e tente novamente.",
        );
        return;
      }
      onSaved();
    } catch {
      setError("Falha de conexão ao salvar. Tente novamente.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="mg-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="mg-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="athlete-form-title"
        ref={dialog}
        onKeyDown={keydown}
      >
        <header className="mg-dialog-head">
          <div>
            <span className="mg-eyebrow">GESTÃO DE ATLETAS</span>
            <h2 id="athlete-form-title">
              {profile ? "Editar perfil" : "Novo atleta"}
            </h2>
          </div>
          <button className="mg-icon" onClick={onClose} aria-label="Fechar">
            <X size={18} />
          </button>
        </header>
        <form onSubmit={submit}>
          <div className="mg-form-scroll">
            {error && (
              <div className="mg-error" role="alert">
                {error}
              </div>
            )}
            <section className="mg-form-section">
              <h3>Dados do atleta</h3>
              <div className="mg-fields">
                <label className="mg-field mg-span">
                  Nome completo
                  <input
                    ref={first}
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    autoComplete="name"
                  />
                </label>
                <label className="mg-field">
                  E-mail
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    autoComplete="email"
                  />
                </label>
                <label className="mg-field">
                  WhatsApp
                  <input
                    value={whatsapp}
                    onChange={(e) => setWhatsapp(e.target.value)}
                    autoComplete="tel"
                    placeholder="+(código do país) (DDD) 99999-9999"
                  />
                </label>
                <label className="mg-field">
                  Nível
                  <select
                    value={level}
                    onChange={(e) =>
                      setLevel(e.target.value as AthleteInput["level"])
                    }
                  >
                    {levels.map((item) => (
                      <option key={item}>{item}</option>
                    ))}
                  </select>
                </label>
                <div className="mg-field">
                  <span>Conexão Garmin</span>
                  <small className="mg-connection">
                    {profile?.connectionLabel ?? "Ainda não conectado"}
                  </small>
                </div>
                {!profile?.demo && (
                  <>
                    <label className="mg-field mg-span">
                      Chave de conexão
                      <input
                        type="password"
                        autoComplete="off"
                        disabled={clearApiKey}
                        value={apiKey}
                        onChange={(e) => setApiKey(e.target.value)}
                        placeholder={
                          profile?.connected
                            ? "Informe uma nova chave para substituir"
                            : "Informe a chave de conexão"
                        }
                      />
                    </label>
                    {profile?.connected && (
                      <label className="mg-check mg-span">
                        <input
                          type="checkbox"
                          checked={clearApiKey}
                          onChange={(e) => setClearApiKey(e.target.checked)}
                        />{" "}
                        Remover chave de conexão atual
                      </label>
                    )}
                  </>
                )}
              </div>
            </section>
            <section className="mg-form-section">
              <h3>Próxima prova</h3>
              <div className="mg-fields">
                <label className="mg-field mg-span">
                  Nome da prova
                  <input
                    value={raceName}
                    onChange={(e) => setRaceName(e.target.value)}
                  />
                </label>
                <label className="mg-field">
                  Data
                  <input
                    type="date"
                    value={raceDate ?? ""}
                    onChange={(e) => setRaceDate(e.target.value)}
                  />
                </label>
                <label className="mg-field">
                  Distância (km)
                  <input
                    type="number"
                    min="0.1"
                    step="0.1"
                    value={raceDistance}
                    onChange={(e) => setRaceDistance(e.target.value)}
                  />
                </label>
                <label className="mg-field">
                  Pace alvo (min/km)
                  <input
                    inputMode="numeric"
                    placeholder="5:30"
                    pattern={"[0-9]{1,2}:[0-5][0-9]"}
                    value={racePace}
                    onChange={(e) => setRacePace(e.target.value)}
                  />
                </label>
              </div>
            </section>
            <section className="mg-form-section">
              <h3>Semana de treinos</h3>
              <p className="mg-hint">
                Vigência do planejamento:{" "}
                {new Date(
                  `${schedule.effectiveFrom}T12:00:00`,
                ).toLocaleDateString("pt-BR")}
                .
              </p>
              <div className="mg-week-editor">
                {weekdays.map((day, index) => {
                  const key = String(index + 1),
                    plan = schedule.week[key] ?? blankPlan();
                  return (
                    <div className="mg-week-edit" key={key}>
                      <strong>{day}</strong>
                      <select
                        aria-label={`${day}: modalidade`}
                        value={plan.modality}
                        onChange={(e) =>
                          updatePlan(key, {
                            modality: e.target
                              .value as TrainingPlan["modality"],
                            ...(e.target.value === "Descanso"
                              ? { distanceKm: null, durationMinutes: null }
                              : {}),
                          })
                        }
                      >
                        {modalities.map((modality) => (
                          <option key={modality}>{modality}</option>
                        ))}
                      </select>
                      <input
                        aria-label={`${day}: distância em km`}
                        type="number"
                        min="0.1"
                        step="0.1"
                        placeholder="km"
                        disabled={plan.modality === "Descanso"}
                        value={plan.distanceKm ?? ""}
                        onChange={(e) =>
                          updatePlan(key, {
                            distanceKm: e.target.value
                              ? Number(e.target.value)
                              : null,
                          })
                        }
                      />
                      <input
                        aria-label={`${day}: duração em minutos`}
                        type="number"
                        min="1"
                        step="1"
                        placeholder="min"
                        disabled={plan.modality === "Descanso"}
                        value={plan.durationMinutes ?? ""}
                        onChange={(e) =>
                          updatePlan(key, {
                            durationMinutes: e.target.value
                              ? Number(e.target.value)
                              : null,
                          })
                        }
                      />
                    </div>
                  );
                })}
              </div>
            </section>
            <section className="mg-form-section">
              <h3>Notas do treinador</h3>
              <label className="mg-field">
                <span className="mg-sr-only">Notas do treinador</span>
                <textarea
                  rows={4}
                  value={coachNotes}
                  onChange={(e) => setCoachNotes(e.target.value)}
                  placeholder="Observações para acompanhar a evolução..."
                />
              </label>
            </section>
          </div>
          <footer className="mg-form-actions">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" disabled={busy}>
              {busy
                ? "Salvando..."
                : profile
                  ? "Salvar alterações"
                  : "Cadastrar atleta"}
            </Button>
          </footer>
        </form>
      </div>
    </div>
  );
}
