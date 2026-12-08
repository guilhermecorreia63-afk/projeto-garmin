"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  ChevronRight,
  Pencil,
  Plus,
  RefreshCw,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import type { AthleteProfile } from "@/lib/management-types";
import AthleteForm from "./athlete-form";

type Props = { onChanged?: () => void };
export default function AthleteManager({ onChanged }: Props) {
  const [athletes, setAthletes] = useState<AthleteProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<AthleteProfile | null | undefined>();
  async function refresh() {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/athletes", { cache: "no-store" });
      const data = await response.json().catch(() => null);
      if (!response.ok)
        throw new Error(
          typeof data?.error === "string"
            ? data.error
            : "Não foi possível carregar os atletas.",
        );
      setAthletes(Array.isArray(data?.athletes) ? data.athletes : []);
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Falha ao carregar os atletas.",
      );
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    void (async () => {
      try {
        const response = await fetch("/api/athletes", { cache: "no-store" });
        const data = await response.json().catch(() => null);
        if (!response.ok)
          throw new Error(
            typeof data?.error === "string"
              ? data.error
              : "Não foi possível carregar os atletas.",
          );
        if (active)
          setAthletes(Array.isArray(data?.athletes) ? data.athletes : []);
      } catch (reason) {
        if (active)
          setError(
            reason instanceof Error
              ? reason.message
              : "Falha ao carregar os atletas.",
          );
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);
  async function saved() {
    setEditing(undefined);
    await refresh();
    onChanged?.();
  }

  return (
    <section className="mg-page">
      <header className="mg-page-head">
        <div>
          <span className="mg-eyebrow">ESPAÇO DO TREINADOR</span>
          <h2>Gestão de atletas</h2>
          <p>Acompanhe perfis, planejamento e evolução em um só lugar.</p>
        </div>
        <Button onClick={() => setEditing(null)}>
          <Plus size={17} /> Cadastrar atleta
        </Button>
      </header>
      {error && (
        <div className="mg-error" role="alert">
          {error}
          <button onClick={() => void refresh()} aria-label="Tentar novamente">
            <RefreshCw size={15} />
          </button>
        </div>
      )}
      <div className="mg-roster-title">
        <div>
          <Users size={17} />
          <h2>Seus atletas</h2>
        </div>
        <span>
          {athletes.length} {athletes.length === 1 ? "perfil" : "perfis"}
        </span>
      </div>
      {loading ? (
        <div className="mg-loading">
          <span className="mg-spinner" /> Carregando perfis...
        </div>
      ) : athletes.length === 0 ? (
        <div className="mg-empty">
          <span>
            <Users size={23} />
          </span>
          <h2>Sua equipe começa aqui</h2>
          <p>
            Cadastre um atleta para organizar treinos e acompanhar sua evolução.
          </p>
          <Button onClick={() => setEditing(null)}>
            <Plus size={16} /> Cadastrar atleta
          </Button>
        </div>
      ) : (
        <div className="mg-athlete-grid">
          {athletes.map((profile) => (
            <article className="mg-athlete-card" key={profile.id}>
              <div className="mg-athlete-top">
                <span className={`mg-avatar${profile.demo ? " demo" : ""}`}>
                  {profile.name
                    .trim()
                    .split(/\s+/)
                    .slice(0, 2)
                    .map((part) => part[0]?.toUpperCase())
                    .join("")}
                </span>
                <div className="mg-athlete-title">
                  <Link href={`/alunos/${encodeURIComponent(profile.id)}`}>
                    <strong>{profile.name}</strong>
                  </Link>
                  <span>{profile.level || "Atleta"}</span>
                </div>
                {profile.demo && <span className="mg-demo">DEMO</span>}
              </div>
              <div className="mg-athlete-meta">
                <span
                  className={`mg-status${profile.connected ? " connected" : ""}`}
                >
                  <i />
                  {profile.connectionLabel}
                </span>
                {profile.raceName && (
                  <span className="mg-race">
                    <Activity size={14} />
                    {profile.raceName}
                  </span>
                )}
              </div>
              <div className="mg-card-actions">
                <Link
                  href={`/alunos/${encodeURIComponent(profile.id)}`}
                  className="mg-consult-link"
                >
                  Consultar atleta <ChevronRight size={16} />
                </Link>
                {!profile.demo && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setEditing(profile)}
                    aria-label={`Editar perfil de ${profile.name}`}
                  >
                    <Pencil size={14} /> Editar
                  </Button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
      {editing !== undefined && (
        <AthleteForm
          profile={editing ?? undefined}
          onClose={() => setEditing(undefined)}
          onSaved={() => void saved()}
        />
      )}
    </section>
  );
}
