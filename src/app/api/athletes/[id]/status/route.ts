import { requireAthlete } from "@/lib/management-service";
import { localOnly } from "@/lib/security";
import { apiError, json } from "@/lib/api-utils";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const denied = localOnly(request);
  if (denied) return denied;
  try {
    const { id } = await context.params;
    const record = await requireAthlete(id);
    return json({
      id,
      lastSync: record.lastSync,
      syncErrors: record.syncErrors,
      coverageStart: record.athlete.coverageStart ?? null,
      coverageEnd: record.athlete.coverageEnd ?? null,
      connected: record.profile.connected,
      connectionLabel: record.profile.connectionLabel,
    });
  } catch (error) {
    return apiError(error);
  }
}
