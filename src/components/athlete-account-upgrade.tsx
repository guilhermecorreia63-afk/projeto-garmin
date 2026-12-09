"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { LockKeyhole } from "lucide-react";
export default function AthleteAccountUpgrade() {
  const [open, setOpen] = useState(false),
    [username, setUsername] = useState(""),
    [password, setPassword] = useState(""),
    [confirm, setConfirm] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const router = useRouter();
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (password !== confirm) {
      setError("As senhas não coincidem.");
      return;
    }
    setBusy(true);
    try {
      const r = await fetch("/api/athlete-auth/register-from-session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
        cache: "no-store",
      });
      const data = await r.json();
      if (!r.ok) throw Error(data.error || "Não foi possível criar sua conta.");
      setPassword("");
      setConfirm("");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao criar a conta.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="athlete-account-upgrade">
      <div>
        <span className="athlete-access-icon">
          <LockKeyhole size={17} />
        </span>
        <div>
          <strong>Ative seu acesso pessoal</strong>
          <p>
            Este código abre seu perfil em modo de leitura. Crie usuário e senha
            para conectar sua Garmin, atualizar a prova e acompanhar seu espaço
            com segurança.
          </p>
        </div>
      </div>
      {!open ? (
        <button type="button" onClick={() => setOpen(true)}>
          Criar usuário e senha
        </button>
      ) : (
        <form onSubmit={submit}>
          <label>
            Usuário
            <input
              required
              minLength={3}
              maxLength={32}
              pattern="[A-Za-z0-9._-]+"
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
          </label>
          <label>
            Senha
            <input
              required
              minLength={12}
              maxLength={128}
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Mínimo 12 caracteres"
            />
          </label>
          <label>
            Confirme sua senha
            <input
              required
              minLength={12}
              maxLength={128}
              type="password"
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
            />
          </label>
          {error && <p role="alert">{error}</p>}
          <div>
            <button disabled={busy}>
              {busy ? "Criando conta…" : "Ativar meu perfil"}
            </button>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                setError("");
              }}
            >
              Cancelar
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
