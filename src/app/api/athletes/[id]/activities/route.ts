import { localOnly } from "@/lib/security";
import { apiError, json } from "@/lib/api-utils";
import { requireAthlete } from "@/lib/management-service";
import {
  listNormalizedActivities,
  listProviderStatuses,
} from "@/lib/activity-store";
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
    await requireAthlete(id);
    const params = new URL(request.url).searchParams;
    const limit = Number(params.get("limit") || 100),
      offset = Number(params.get("offset") || 0);
    return json({
      activities: await listNormalizedActivities(id, limit, offset),
      providers: await listProviderStatuses(id),
    });
  } catch (error) {
    return apiError(error);
  }
}
