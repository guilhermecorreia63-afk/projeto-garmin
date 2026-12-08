import { notFound } from "next/navigation";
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
  if (process.env.VERCEL) notFound();
  const { id } = await params;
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
