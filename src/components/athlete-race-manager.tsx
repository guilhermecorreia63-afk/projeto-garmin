"use client";
import { useEffect, useState } from "react";
import { CalendarDays, Flag, Plus, Save, Star, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
type Race = {
  id: string;
  athleteId: string;
  name: string;
  date: string;
  distanceKm: number | null;
  paceMinPerKm: number | null;
  status: "planned" | "completed" | "cancelled";
  isPrimary: boolean;
  source: string;
  createdAt: string;
  updatedAt: string;
};
type Draft = {
  name: string;
  date: string;
  distanceKm: string;
  pace: string;
  isPrimary: boolean;
};
const empty = (): Draft => ({
  name: "",
  date: "",
  distanceKm: "",
  pace: "",
  isPrimary: false,
});
const showPace = (v: number | null) =>
  v == null
    ? "—"
    : `${Math.floor(v)}:${String(Math.round((v % 1) * 60)).padStart(2, "0")}`;
export default function AthleteRaceManager({
  athleteId,
  selfMode = false,
  readOnly = false,
  initialRaces,
}: {
  athleteId?: string;
  selfMode?: boolean;
  readOnly?: boolean;
  initialRaces?: Race[];
}) {
  const [races, setRaces] = useState<Race[]>(initialRaces || []),
    [form, setForm] = useState<Draft>(empty()),
    [editing, setEditing] = useState(""),
    [formOpen, setFormOpen] = useState(false),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState("");
  const base = selfMode
    ? "/api/athlete/me/races"
    : `/api/athletes/${encodeURIComponent(athleteId || "")}/races`;
  async function refresh() {
    const r = await fetch(base, { cache: "no-store" });
    const d = await r.json();
    if (!r.ok) throw Error(d.error || "Não foi possível carregar provas.");
    setRaces(d.races || []);
  }
  useEffect(() => {
    if (readOnly && initialRaces !== undefined) {
      setRaces(initialRaces);
      return;
    }
    void refresh().catch((e) => setNotice(e.message));
  }, [base, readOnly, initialRaces]);
  function edit(race: Race) {
    setEditing(race.id);
    setFormOpen(true);
    setForm({
      name: race.name,
      date: race.date,
      distanceKm: race.distanceKm?.toString() || "",
      pace: showPace(race.paceMinPerKm),
      isPrimary: race.isPrimary,
    });
  }
  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setNotice("");
    const match = /^(\d{1,2}):([0-5]\d)$/.exec(form.pace);
    if (form.pace && !match) {
      setNotice("Informe o pace como m:ss por km.");
      setBusy(false);
      return;
    }
    try {
      const payload = {
        name: form.name.trim(),
        date: form.date,
        distanceKm: form.distanceKm ? Number(form.distanceKm) : null,
        paceMinPerKm: match ? Number(match[1]) + Number(match[2]) / 60 : null,
        isPrimary: form.isPrimary,
      };
      const endpoint = editing
        ? `${base}/${encodeURIComponent(editing)}`
        : base;
      const response = await fetch(endpoint, {
        method: editing ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        cache: "no-store",
      });
      const data = await response.json();
      if (!response.ok)
        throw Error(data.error || "Não foi possível salvar a prova.");
      setForm(empty());
      setEditing("");
      setFormOpen(false);
      setNotice(
        selfMode && data.coachNotified
          ? "Prova salva. O treinador recebeu uma notificação."
          : "Prova salva no calendário.",
      );
      await refresh();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Falha ao salvar.");
    } finally {
      setBusy(false);
    }
  }
  async function cancel(id: string) {
    if (!window.confirm("Remover esta prova do calendário?")) return;
    try {
      const response = await fetch(`${base}/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      const data = await response.json();
      if (!response.ok)
        throw Error(data.error || "Não foi possível remover a prova.");
      setNotice(
        selfMode && data.coachNotified
          ? "Prova removida. O treinador foi avisado."
          : "Prova removida.",
      );
      await refresh();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Falha ao remover.");
    }
  }
  return (
    <section className="athlete-race-manager">
      <header>
        <div>
          <span>CALENDÁRIO DE PROVAS</span>
          <h3>Minhas provas</h3>
          <p>
            Adicione quantas provas estiver acompanhando. O treinador recebe uma
            notificação quando você altera o calendário.
          </p>
        </div>
        {!readOnly && (
          <Button
            size="sm"
            onClick={() => {
              setEditing("");
              setForm(empty());
              setFormOpen(true);
            }}
          >
            <Plus size={14} />
            Adicionar prova
          </Button>
        )}
      </header>
      {notice && (
        <p className="athlete-race-notice" role="status">
          {notice}
          <button onClick={() => setNotice("")} aria-label="Fechar aviso">
            ×
          </button>
        </p>
      )}
      {races.length ? (
        <div className="athlete-race-list">
          {races.map((race) => (
            <article key={race.id}>
              <div className="athlete-race-date">
                <CalendarDays size={16} />
                <span>
                  {new Date(`${race.date}T12:00:00Z`).toLocaleDateString(
                    "pt-BR",
                    {
                      weekday: "short",
                      day: "numeric",
                      month: "short",
                      year: "numeric",
                      timeZone: "UTC",
                    },
                  )}
                </span>
              </div>
              <div className="athlete-race-info">
                <strong>
                  {race.name}
                  {race.isPrimary && (
                    <span className="athlete-primary-race">
                      <Star size={12} /> Principal
                    </span>
                  )}
                </strong>
                <span>
                  {race.distanceKm !== null ? `${race.distanceKm} km` : ""}
                  {race.paceMinPerKm !== null
                    ? ` · alvo ${showPace(race.paceMinPerKm)} min/km`
                    : ""}
                </span>
              </div>
              {!readOnly && (
                <div className="athlete-race-actions">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => edit(race)}
                  >
                    Editar
                  </Button>
                  <button
                    type="button"
                    onClick={() => void cancel(race.id)}
                    aria-label={`Remover ${race.name}`}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              )}
            </article>
          ))}
        </div>
      ) : (
        <p className="athlete-empty">
          Nenhuma prova foi adicionada ao calendário.
        </p>
      )}
      {!readOnly && formOpen && (
        <form className="athlete-race-form" onSubmit={save}>
          <div className="athlete-race-form-head">
            <strong>{editing ? "Editar prova" : "Adicionar prova"}</strong>
            <button
              type="button"
              aria-label="Fechar formulário"
              onClick={() => {
                setEditing("");
                setForm(empty());
                setFormOpen(false);
              }}
            >
              <X size={16} />
            </button>
          </div>
          <label>
            Nome da prova
            <input
              required
              maxLength={120}
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="Maratona ou corrida de rua"
            />
          </label>
          <div>
            <label>
              Data
              <input
                type="date"
                required
                value={form.date}
                onChange={(e) => setForm({ ...form, date: e.target.value })}
              />
            </label>
            <label>
              Distância (km)
              <input
                type="number"
                min="0.1"
                max="500"
                step="0.1"
                value={form.distanceKm}
                onChange={(e) =>
                  setForm({ ...form, distanceKm: e.target.value })
                }
              />
            </label>
          </div>
          <label>
            Pace-alvo opcional (m:ss/km)
            <input
              inputMode="numeric"
              pattern="[0-9]{1,2}:[0-5][0-9]"
              placeholder="5:30"
              value={form.pace}
              onChange={(e) => setForm({ ...form, pace: e.target.value })}
            />
          </label>
          <label className="athlete-race-primary">
            <input
              type="checkbox"
              checked={form.isPrimary}
              onChange={(e) =>
                setForm({ ...form, isPrimary: e.target.checked })
              }
            />
            Definir como prova principal
          </label>
          <div>
            <Button type="submit" size="sm" disabled={busy}>
              <Save size={14} />
              {busy ? "Salvando…" : "Salvar prova"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                setEditing("");
                setForm(empty());
                setFormOpen(false);
              }}
            >
              Cancelar
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}
