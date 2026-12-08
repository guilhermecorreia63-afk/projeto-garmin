import { synchronize } from "@/lib/garmin/sync";
import { GarminError } from "@/lib/garmin/client";
import { localOnly } from "@/lib/security";
export const runtime = "nodejs";
export const maxDuration = 240;
export async function POST(request: Request) {
  const denied = localOnly(request);
  if (denied) return denied;
  try {
    return Response.json(await synchronize(), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    const status =
      error instanceof GarminError
        ? error.status >= 400 && error.status <= 599
          ? error.status
          : 502
        : 500;
    return Response.json(
      {
        error:
          error instanceof GarminError
            ? error.message
            : "Nao foi possivel sincronizar. Dados salvos preservados.",
      },
      { status, headers: { "Cache-Control": "no-store" } },
    );
  }
}
