import { localOnly } from "@/lib/security";
import { apiError, json, readBody } from "@/lib/api-utils";
import { requireAthlete } from "@/lib/management-service";
import {
  approveMessages,
  createMessageDraft,
  editMessage,
  listMessages,
  openMessage,
} from "@/lib/message-queue";
import { z } from "zod";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const createSchema = z.object({
  activityId: z.string().min(1).max(80).optional(),
});
const patchSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("edit"),
    messageId: z.string().uuid(),
    body: z.string().trim().min(1).max(2000),
  }),
  z.object({
    action: z.literal("approve"),
    messageIds: z.array(z.string().uuid()).min(1).max(50),
    approvedBy: z.string().trim().min(1).max(120).default("coach-local"),
  }),
  z.object({ action: z.literal("open"), messageId: z.string().uuid() }),
]);
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const denied = localOnly(request);
  if (denied) return denied;
  try {
    const { id } = await context.params;
    await requireAthlete(id, true);
    return json({ messages: await listMessages(id) });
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
    const draft = await createMessageDraft(id, body.activityId);
    return draft
      ? json(draft, 201)
      : json({ error: "Atividade não encontrada para criar o rascunho." }, 404);
  } catch (error) {
    return apiError(error);
  }
}
export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const denied = localOnly(request);
  if (denied) return denied;
  try {
    const { id } = await context.params;
    await requireAthlete(id, true);
    const body = await readBody(request, patchSchema);
    if (body.action === "edit")
      return (await editMessage(id, body.messageId, body.body))
        ? json({ ok: true })
        : json({ error: "Somente rascunhos podem ser editados." }, 409);
    if (body.action === "approve") {
      const ids = await approveMessages(id, body.messageIds, body.approvedBy);
      return ids
        ? json({ approved: ids })
        : json(
            {
              error:
                "Todos os rascunhos precisam pertencer ao atleta e estar em estado rascunho.",
            },
            409,
          );
    }
    const url = await openMessage(id, body.messageId);
    return url
      ? json({ url, status: "opened" })
      : json(
          {
            error: "A mensagem precisa ser aprovada antes de abrir o WhatsApp.",
          },
          409,
        );
  } catch (error) {
    return apiError(error);
  }
}
