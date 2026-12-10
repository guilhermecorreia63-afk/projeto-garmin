import { cookies } from "next/headers";
import AthletePortal from "@/components/athlete-portal";
import AthleteAccessForm from "@/components/athlete-access-form";
import { athleteAccountView, athleteView } from "@/lib/access-links";
import { athleteAccountIsActive } from "@/lib/athlete-accounts";
import { athleteCookieName, verifyAthleteSession } from "@/lib/coach-auth";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function generateMetadata() {
  return {
    title: "Meu perfil de treino | CoachPulse",
    robots: { index: false, follow: false, noarchive: true },
    referrer: "no-referrer" as const,
  };
}
export default async function AthleteHome() {
  const jar = await cookies();
  const accountToken = jar.get(athleteCookieName)?.value;
  const account = verifyAthleteSession(accountToken);
  if (
    account &&
    (await athleteAccountIsActive(account.accountId, account.athleteId,account.issuedAt))
  ) {
    const profile = await athleteAccountView(account.athleteId).catch(
      () => null,
    );
    if (profile)
      return <AthletePortal data={profile} sessionBased accountBased />;
  }
  const token = jar.get("coachpulse_athlete_access")?.value;
  if (!token) return <AthleteAccessForm />;
  const data = await athleteView(token).catch(() => null);
  if (!data) return <AthleteAccessForm expired />;
  return <AthletePortal data={data} sessionBased />;
}
