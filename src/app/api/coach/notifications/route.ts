import { localOnly } from "@/lib/security";
import { apiError, json, readBody } from "@/lib/api-utils";
import { database, initializeDatabase } from "@/lib/db";
import { z } from "zod";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  const denied = localOnly(request);
  if (denied) return denied;
  try {
    await initializeDatabase();
    const result = await database().execute(
      "SELECT n.id,n.athlete_id,a.nome AS athlete_name,n.kind,n.title,n.body,n.created_at,n.read_at FROM coach_notifications n JOIN athletes a ON a.id=n.athlete_id ORDER BY n.created_at DESC LIMIT 100",
    );
    return json({
      notifications: result.rows.map((row) => ({
        id: String(row.id),
        athleteId: String(row.athlete_id),
        athleteName: String(row.athlete_name),
        kind: String(row.kind),
        title: String(row.title),
        body: String(row.body),
        createdAt: String(row.created_at),
        readAt: row.read_at === null ? null : String(row.read_at),
      })),
    });
  } catch (error) {
    return apiError(error);
  }
}
const schema = z.object({ id: z.string().uuid() });
export async function PATCH(request: Request) {
  const denied = localOnly(request);
  if (denied) return denied;
  try {
    const { id } = await readBody(request, schema);
    await initializeDatabase();
    const result = await database().execute({
      sql: "UPDATE coach_notifications SET read_at=? WHERE id=? AND read_at IS NULL",
      args: [new Date().toISOString(), id],
    });
    return result.rowsAffected
      ? json({ ok: true })
      : json({ error: "Notificação não encontrada." }, 404);
  } catch (error) {
    return apiError(error);
  }
}
