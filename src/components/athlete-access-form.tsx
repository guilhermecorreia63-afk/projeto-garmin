"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Activity, KeyRound } from "lucide-react";
type Mode = "login" | "register" | "code";
export default function AthleteAccessForm({
  expired = false,
}: {
  expired?: boolean;
}) {
  const [mode, setMode] = useState<Mode>("login"),
    [code, setCode] = useState(""),
    [username, setUsername] = useState(""),
    [password, setPassword] = useState(""),
    [confirm, setConfirm] = useState(""),
    [error, setError] = useState(
      expired
        ? "O código anterior expirou ou foi revogado. Entre com sua conta ou use um novo convite."
        : "",
    ),
    [busy, setBusy] = useState(false);
  const router = useRouter();
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      if (mode === "register" && password !== confirm)
        throw Error("As senhas não coincidem.");
      const endpoint =
        mode === "login"
          ? "/api/athlete-auth/login"
          : mode === "register"
            ? "/api/athlete-auth/register"
            : "/api/athlete-access/session";
      const payload =
        mode === "login"
          ? { username, password }
          : mode === "register"
            ? { inviteCode: code, username, password }
            : { code };
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        cache: "no-store",
      });
      const result = await response.json();
      if (!response.ok) throw Error(result.error || "Não foi possível entrar.");
      setPassword("");
      setConfirm("");
      setCode("");
      router.refresh();
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Não foi possível validar seus dados.",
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
        <h1>
          {mode === "register"
            ? "Ative sua conta"
            : mode === "code"
              ? "Acesso temporário"
              : "Entre no seu perfil"}
        </h1>
        <p>
          {mode === "register"
            ? "Use o código individual do treinador para criar seu usuário e senha. Depois, acesse sempre pelo link geral."
            : mode === "code"
              ? "Use o código para abrir uma sessão individual de leitura."
              : "Entre com seu usuário e senha para consultar seu perfil, treinos, recuperação e desafios."}
        </p>
        <nav className="athlete-auth-modes" aria-label="Tipo de acesso">
          {(
            [
              ["login", "Entrar"],
              ["register", "Criar conta"],
              ["code", "Código temporário"],
            ] as const
          ).map(([key, label]) => (
            <button
              type="button"
              key={key}
              aria-pressed={mode === key}
              onClick={() => {
                setMode(key);
                setError("");
              }}
            >
              {label}
            </button>
          ))}
        </nav>
        <form onSubmit={submit}>
          {mode !== "code" && (
            <>
              <label htmlFor="athlete-username">Usuário</label>
              <input
                id="athlete-username"
                autoComplete="username"
                minLength={3}
                maxLength={32}
                pattern="[A-Za-z0-9._-]+"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Seu usuário"
              />
            </>
          )}
          {mode !== "login" && (
            <>
              <label htmlFor="athlete-access-code">
                Código individual do treinador
              </label>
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
                placeholder="Cole o código de convite"
              />
            </>
          )}
          {mode !== "code" && (
            <>
              <label htmlFor="athlete-password">Senha</label>
              <input
                id="athlete-password"
                type="password"
                autoComplete={
                  mode === "register" ? "new-password" : "current-password"
                }
                minLength={mode === "register" ? 12 : 1}
                maxLength={128}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={
                  mode === "register" ? "Mínimo 12 caracteres" : "Sua senha"
                }
              />
            </>
          )}
          {mode === "register" && (
            <>
              <label htmlFor="athlete-password-confirm">Confirme a senha</label>
              <input
                id="athlete-password-confirm"
                type="password"
                autoComplete="new-password"
                minLength={12}
                maxLength={128}
                required
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
              />
            </>
          )}
          <button disabled={busy}>
            {busy
              ? "Validando…"
              : mode === "register"
                ? "Criar minha conta"
                : mode === "code"
                  ? "Acessar meu perfil"
                  : "Entrar"}
          </button>
        </form>
        {error && (
          <p className="athlete-access-error" role="alert">
            {error}
          </p>
        )}
        <small>
          {mode === "register"
            ? "O código de convite é usado uma vez. Sua senha é armazenada como hash e não pode ser lida pelo treinador."
            : "Cada usuário acessa apenas o perfil do atleta associado à sua conta."}
        </small>
      </section>
    </main>
  );
}
