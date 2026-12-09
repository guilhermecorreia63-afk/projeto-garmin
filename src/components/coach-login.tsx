"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Activity, LockKeyhole } from "lucide-react";
export default function CoachLogin({
  returnTo = "/",
  configured = true,
}: {
  returnTo?: string;
  configured?: boolean;
}) {
  const [password, setPassword] = useState(""),
    [error, setError] = useState(
      configured
        ? ""
        : "O login não está configurado. Adicione COACH_ACCESS_PASSWORD e COACH_SESSION_SECRET nas variáveis da Vercel.",
    ),
    [busy, setBusy] = useState(false);
  const router = useRouter();
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
        cache: "no-store",
      });
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.error || "Não foi possível entrar.");
      setPassword("");
      router.replace(
        returnTo.startsWith("/") && !returnTo.startsWith("//") ? returnTo : "/",
      );
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível autenticar.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="coach-login-page">
      <div className="coach-login-brand">
        <Activity size={20} /> coach<span>pulse</span>
      </div>
      <section className="coach-login-card">
        <div className="coach-login-icon">
          <LockKeyhole size={20} />
        </div>
        <span>ÁREA DO TREINADOR</span>
        <h1>Entrar no CoachPulse</h1>
        <p>
          O painel contém dados pessoais e métricas de saúde. Entre com a senha
          privada do treinador.
        </p>
        <form onSubmit={submit}>
          <label htmlFor="coach-password">Senha do treinador</label>
          <input
            id="coach-password"
            type="password"
            autoComplete="current-password"
            minLength={16}
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <button disabled={busy || !configured}>
            {busy ? "Entrando…" : "Entrar"}
          </button>
        </form>
        {error && (
          <p className="coach-login-error" role="alert">
            {error}
          </p>
        )}
        <small>
          Acesso protegido. A senha nunca é armazenada no banco ou enviada ao
          navegador além do formulário de autenticação.
        </small>
      </section>
    </main>
  );
}
