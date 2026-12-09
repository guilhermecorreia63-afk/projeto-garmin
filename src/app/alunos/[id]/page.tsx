import { notFound, redirect } from "next/navigation";
import { cookies } from "next/headers";
import {
  coachAuthConfigured,
  coachCookieName,
  verifyCoachSession,
} from "@/lib/coach-auth";
import AthleteConsultation from "@/components/athlete-consultation";
import { consultationData } from "@/lib/management-service";
import { ApiError } from "@/lib/api-utils";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export default async function AthletePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (process.env.VERCEL) {
    const session = (await cookies()).get(coachCookieName)?.value;
    if (!coachAuthConfigured())
      return (
        <main>
          Configure COACH_ACCESS_PASSWORD e COACH_SESSION_SECRET no ambiente da
          Vercel.
        </main>
      );
    if (!verifyCoachSession(session))
      redirect(`/login?returnTo=${encodeURIComponent(`/alunos/${id}`)}`);
  }
  try {
    const record = await consultationData(id);
    return <AthleteConsultation initialData={record} />;
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) notFound();
    return (
      <main style={{ padding: 40 }}>
        Nao foi possivel abrir a ficha. Verifique o banco e a configuracao de
        criptografia. <a href="/">Voltar ao painel</a>
      </main>
    );
  }
}
