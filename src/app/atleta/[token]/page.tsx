import { notFound } from "next/navigation";
import { athleteView } from "@/lib/access-links";
import AthletePortal from "@/components/athlete-portal";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function generateMetadata() {
  return {
    title: "Meu espaço de treino | CoachPulse",
    robots: { index: false, follow: false, noarchive: true },
    referrer: "no-referrer" as const,
  };
}
export default async function AthletePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const view = await athleteView(token).catch(() => null);
  if (!view) notFound();
  return <AthletePortal data={view} accessLinkToken={token} />;
}
