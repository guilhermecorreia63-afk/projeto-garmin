"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Bell, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
type Notice = {
  id: string;
  athleteId: string;
  athleteName: string;
  kind: string;
  title: string;
  body: string;
  createdAt: string;
  readAt: string | null;
};
export default function CoachNotifications() {
  const [items, setItems] = useState<Notice[]>([]),
    [error, setError] = useState("");
  async function load() {
    try {
      const r = await fetch("/api/coach/notifications", { cache: "no-store" });
      const d = await r.json();
      if (!r.ok)
        throw Error(d.error || "Não foi possível carregar notificações.");
      setItems(d.notifications || []);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Falha ao buscar notificações.",
      );
    }
  }
  useEffect(() => {
    void load();
  }, []);
  async function markRead(id: string) {
    const r = await fetch("/api/coach/notifications", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    });
    if (r.ok) await load();
  }
  const unread = items.filter((n) => !n.readAt).length;
  return (
    <section className="coach-race-notifications">
      <header>
        <div>
          <span>
            <Bell size={13} /> AVISOS DE PROVAS
          </span>
          <h2>Notificações do atleta{unread ? ` · ${unread} nova(s)` : ""}</h2>
          <p>
            Quando o atleta atualiza sua prova no perfil, ela aparece aqui para
            o planejamento.
          </p>
        </div>
      </header>
      {error && <p role="alert">{error}</p>}
      {items.length
        ? items.map((item) => (
            <article key={item.id} className={item.readAt ? "read" : ""}>
              <div>
                <strong>{item.title}</strong>
                <span>
                  {item.athleteName} ·{" "}
                  {new Date(item.createdAt).toLocaleString("pt-BR")}
                </span>
                <p>{item.body}</p>
              </div>
              <div>
                <Button asChild variant="outline" size="sm">
                  <Link href={`/alunos/${encodeURIComponent(item.athleteId)}`}>
                    Abrir ficha
                  </Link>
                </Button>
                {!item.readAt && (
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label="Marcar notificação como lida"
                    onClick={() => void markRead(item.id)}
                  >
                    <Check size={14} />
                    Lida
                  </Button>
                )}
              </div>
            </article>
          ))
        : !error && (
            <p className="coach-notifications-empty">
              Nenhuma alteração de prova informada ainda.
            </p>
          )}
    </section>
  );
}
