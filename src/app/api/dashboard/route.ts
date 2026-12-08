import { getDashboard } from "@/lib/dashboard";
import { localOnly } from "@/lib/security";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  const denied = localOnly(request);
  if (denied) return denied;
  try {
    return Response.json(await getDashboard(), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return Response.json(
      { error: "Banco indisponivel. Verifique a configuracao libSQL/Turso." },
      { status: 503 },
    );
  }
}
