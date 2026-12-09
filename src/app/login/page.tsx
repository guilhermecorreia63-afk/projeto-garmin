import CoachLogin from "@/components/coach-login";
import { coachAuthConfigured } from "@/lib/coach-auth";
export const dynamic = "force-dynamic";
export async function generateMetadata() {
  return {
    title: "Entrar | CoachPulse",
    robots: { index: false, follow: false },
  };
}
export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ returnTo?: string }>;
}) {
  const params = await searchParams;
  const path = params.returnTo || "/";
  const safe =
    path.startsWith("/") && !path.startsWith("//") && !path.includes("\\")
      ? path
      : "/";
  return <CoachLogin returnTo={safe} configured={coachAuthConfigured()} />;
}
