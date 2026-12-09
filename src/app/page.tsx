import Dashboard from "@/components/dashboard";
import { getDashboard } from "@/lib/dashboard";
import { cookies } from "next/headers";
import {
  coachAuthConfigured,
  coachCookieName,
  verifyCoachSession,
} from "@/lib/coach-auth";
import CoachLogin from "@/components/coach-login";
import {
  classifyDatabaseError,
  runtimeDatabaseConfiguration,
} from "@/lib/runtime-diagnostics";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  if (process.env.VERCEL) {
    const query = await searchParams;
    const token = (await cookies()).get(coachCookieName)?.value;
    if (!verifyCoachSession(token))
      return (
        <CoachLogin
          returnTo={query.tab === "coach" ? "/coach" : "/"}
          configured={coachAuthConfigured()}
        />
      );
  }
  try {
    return (
      <Dashboard
        initialData={await getDashboard()}
        coachLogoutEnabled={Boolean(process.env.VERCEL)}
      />
    );
  } catch (error) {
    const diagnosis = classifyDatabaseError(error);
    const config = runtimeDatabaseConfiguration();
    console.error(
      "[CoachPulse] database initialization failed",
      JSON.stringify({ diagnosis, ...config }),
    );
    return (
      <main className="runtime-database-error">
        <h1>Banco indisponível</h1>
        <p>
          Falha identificada: <code>{diagnosis}</code>. Os valores secretos não
          são exibidos.
        </p>
        <ul>
          <li>
            URL do banco:{" "}
            {config.databaseUrlConfigured
              ? `${config.databaseKind} (${config.urlVariable})`
              : "ausente"}
          </li>
          <li>
            Token de autenticação:{" "}
            {config.authTokenConfigured
              ? `configurado (${config.authTokenVariable})`
              : "ausente"}
          </li>
          <li>
            ENCRYPTION_SECRET:{" "}
            {!config.encryptionSecretConfigured
              ? "ausente"
              : config.encryptionSecretLengthValid
                ? "configurado"
                : "curto (mínimo 32 bytes)"}
          </li>
        </ul>
        <p>
          Confira se as variáveis estão no ambiente <strong>Production</strong>{" "}
          do projeto Vercel e faça um redeploy após alterá-las.
        </p>
      </main>
    );
  }
}
