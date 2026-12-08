import { synchronize } from "@/lib/garmin/sync";
import { localOnly } from "@/lib/security";
import { apiError, json } from "@/lib/api-utils";
import { syncStrava } from "@/lib/providers/sync-strava";
import { database, initializeDatabase } from "@/lib/db";
export const runtime = "nodejs";
export const maxDuration = 240;
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const denied = localOnly(request);
  if (denied) return denied;
  try {
    return json(await synchronize((await context.params).id));
  } catch (error) {
    return apiError(error);
  }
}

export async function PUT(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const denied = localOnly(request);
  if (denied) return denied;
  try {
    return json(await syncStrava((await context.params).id));
  } catch (error) {
    return apiError(error);
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const denied = localOnly(request);
  if (denied) return denied;
  try {
    const { id } = await context.params;
    await initializeDatabase();
    const result = await database().execute({
      sql: "UPDATE provider_connections SET status='revoked',access_token_encrypted='',refresh_token_encrypted='',updated_at=datetime('now') WHERE athlete_id=? AND provider='strava' AND status='active'",
      args: [id],
    });
    return json({ ok: true, disconnected: result.rowsAffected > 0 });
  } catch (error) {
    return apiError(error);
  }
}
