import Dashboard from "@/components/dashboard";
import { getDashboard } from "@/lib/dashboard";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export default async function Home() {
  if (process.env.VERCEL)
    return (
      <main style={{ padding: 48 }}>
        Piloto local protegido. Configure autenticacao de treinadores antes de
        publicar dados pessoais na Vercel.
      </main>
    );
  try {
    return <Dashboard initialData={await getDashboard()} />;
  } catch {
    return (
      <main style={{ padding: 48 }}>
        Banco indisponivel. Verifique TURSO_DATABASE_URL e TURSO_AUTH_TOKEN no
        arquivo .env.local e reinicie o servidor.
      </main>
    );
  }
}
