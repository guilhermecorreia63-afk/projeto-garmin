import { localOnly } from "@/lib/security";
import { apiError, json, readBody } from "@/lib/api-utils";
import { requireAthlete } from "@/lib/management-service";
import {
  createAccessLink,
  listAccessLinks,
  revokeAccessLink,
} from "@/lib/access-links";
import { z } from "zod";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const createSchema = z.object({
  days: z.number().int().min(1).max(90).default(30),
  scopes: z
    .array(z.enum(["profile", "activities", "health", "goals", "messages"]))
    .min(1)
    .max(5)
    .default(["profile", "activities", "health", "goals", "messages"]),
});
const revokeSchema = z.object({ id: z.string().uuid() });
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const denied = localOnly(request);
  if (denied) return denied;
  try {
    const { id } = await context.params;
    await requireAthlete(id, true);
    return json({ links: await listAccessLinks(id) });
  } catch (error) {
    return apiError(error);
  }
}
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const denied = localOnly(request);
  if (denied) return denied;
  try {
    const { id } = await context.params;
    await requireAthlete(id, true);
    const body = await readBody(request, createSchema);
    const { token, ...link } = await createAccessLink(
      id,
      body.scopes,
      body.days,
    );
    const requestUrl = new URL(request.url);
    const forwardedHost = request.headers.get("x-forwarded-host");
    const host =
      forwardedHost || request.headers.get("host") || requestUrl.host;
    const localHost = /^(localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/.test(
      host,
    );
    const protocol =
      request.headers.get("x-forwarded-proto") ||
      requestUrl.protocol.slice(0, -1);
    const base = (
      localHost
        ? `${protocol}://${host}`
        : process.env.APP_URL || requestUrl.origin
    ).replace(/\/$/, "");
    return json({ ...link, url: `${base}/atleta`, accessCode: token }, 201);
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
    await requireAthlete(id, true);
    const body = await readBody(request, revokeSchema);
    return (await revokeAccessLink(id, body.id))
      ? json({ ok: true })
      : json({ error: "Link não encontrado ou já revogado." }, 404);
  } catch (error) {
    return apiError(error);
  }
}
