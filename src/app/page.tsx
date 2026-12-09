import Dashboard from "@/components/dashboard";
import { getDashboard } from "@/lib/dashboard";
import { cookies } from "next/headers";
import {
  coachAuthConfigured,
  coachCookieName,
  verifyCoachSession,
} from "@/lib/coach-auth";
import CoachLogin from "@/components/coach-login";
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
  } catch {
    return (
      <main style={{ padding: 48 }}>
        Banco indisponível. Configure a URL e o token do Turso e
        ENCRYPTION_SECRET no ambiente do servidor.
      </main>
    );
  }
}
