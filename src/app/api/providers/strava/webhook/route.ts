import {
  safeEqual,
  storeStravaWebhook,
} from "../../../../../lib/providers/strava";
import { processStravaEvent } from "../../../../../lib/providers/sync-strava";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const query = new URL(request.url).searchParams;
  const token = process.env.STRAVA_WEBHOOK_VERIFY_TOKEN;
  const callbackSecret = process.env.STRAVA_WEBHOOK_CALLBACK_SECRET;
  const challenge = query.get("hub.challenge");
  if (
    query.get("hub.mode") !== "subscribe" ||
    !token ||
    !callbackSecret ||
    !safeEqual(query.get("key") || "", callbackSecret) ||
    !challenge ||
    !safeEqual(query.get("hub.verify_token") || "", token)
  )
    return Response.json({ error: "Não autorizado." }, { status: 403 });
  return Response.json(
    { "hub.challenge": challenge },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(request: Request) {
  const raw = await request.text();
  if (
    raw.length > 100_000 ||
    request.headers.get("content-type")?.split(";")[0] !== "application/json"
  )
    return Response.json({ error: "Webhook inválido." }, { status: 400 });
  try {
    const payload = JSON.parse(raw) as Record<string, unknown>;
    if (
      !payload ||
      typeof payload !== "object" ||
      !["activity", "athlete"].includes(String(payload.object_type)) ||
      !["create", "update", "delete"].includes(String(payload.aspect_type)) ||
      typeof payload.object_id !== "number" ||
      typeof payload.owner_id !== "number" ||
      typeof payload.event_time !== "number"
    )
      return Response.json({ error: "Evento inválido." }, { status: 400 });
    const expectedSubscription = process.env.STRAVA_SUBSCRIPTION_ID;
    const callbackSecret = process.env.STRAVA_WEBHOOK_CALLBACK_SECRET;
    if (
      !callbackSecret ||
      !safeEqual(
        new URL(request.url).searchParams.get("key") || "",
        callbackSecret,
      ) ||
      !expectedSubscription ||
      String(payload.subscription_id) !== expectedSubscription
    )
      return Response.json(
        { error: "Webhook ainda não configurado ou assinatura divergente." },
        { status: 403 },
      );
    await storeStravaWebhook(payload);
    await processStravaEvent(payload);
    return new Response(null, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return Response.json(
      { error: "Não foi possível registrar o webhook." },
      { status: 500 },
    );
  }
}
