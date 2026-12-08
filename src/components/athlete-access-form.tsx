"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Activity, KeyRound } from "lucide-react";
export default function AthleteAccessForm({
  expired = false,
}: {
  expired?: boolean;
}) {
  const [code, setCode] = useState(""),
    [error, setError] = useState(
      expired
        ? "Este acesso expirou ou foi revogado. Solicite um novo código ao treinador."
        : "",
    ),
    [busy, setBusy] = useState(false);
  const router = useRouter();
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const response = await fetch("/api/athlete-access/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
        cache: "no-store",
      });
      const body = await response.json();
      if (!response.ok)
        throw new Error(body.error || "Código inválido ou expirado.");
      setCode("");
      router.refresh();
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Não foi possível validar seu acesso.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="athlete-access-page">
      <header className="athlete-portal-head">
        <div className="athlete-mark">
          <Activity size={19} />
        </div>
        <span>
          COACHPULSE <i>ATLETA</i>
        </span>
      </header>
      <section className="athlete-access-card">
        <span className="athlete-access-icon">
          <KeyRound size={20} />
        </span>
        <span>SEU ESPAÇO DE TREINO</span>
        <h1>Entre no seu perfil</h1>
        <p>
          Use o código individual enviado pelo seu treinador para acessar apenas
          os seus treinos, desafios e feedbacks autorizados.
        </p>
        <form onSubmit={submit}>
          <label htmlFor="athlete-access-code">Código de acesso</label>
          <input
            id="athlete-access-code"
            type="password"
            autoComplete="one-time-code"
            autoCapitalize="none"
            spellCheck={false}
            minLength={40}
            maxLength={64}
            required
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="Cole seu código pessoal"
          />
          <button disabled={busy}>
            {busy ? "Validando…" : "Acessar meu perfil"}
          </button>
        </form>
        {error && (
          <p className="athlete-access-error" role="alert">
            {error}
          </p>
        )}
        <small>
          O código é individual, pode ser revogado pelo treinador e não aparece
          no endereço do navegador.
        </small>
      </section>
    </main>
  );
}
