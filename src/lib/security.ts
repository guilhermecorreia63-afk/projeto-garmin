import "server-only";
import {
  coachAuthConfigured,
  coachRequestAuthorized,
  sameOriginRequest,
} from "./coach-auth";
export function localOnly(request: Request): Response | null {
  if (process.env.VERCEL) {
    if (!coachAuthConfigured())
      return Response.json(
        {
          error:
            "Login do treinador não configurado. Defina COACH_ACCESS_PASSWORD e COACH_SESSION_SECRET.",
        },
        { status: 503 },
      );
    if (!coachRequestAuthorized(request))
      return Response.json(
        { error: "Entre com a conta do treinador." },
        { status: 401 },
      );
    if (
      !["GET", "HEAD", "OPTIONS"].includes(request.method) &&
      !sameOriginRequest(request)
    )
      return Response.json(
        { error: "Origem não autorizada." },
        { status: 403 },
      );
    return null;
  }
  const host = request.headers.get("host") || new URL(request.url).host;
  if (!/^(localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/.test(host))
    return Response.json(
      { error: "Acesso restrito ao ambiente local." },
      { status: 403 },
    );
  const origin = request.headers.get("origin");
  if (origin && origin !== `http://${host}` && origin !== `https://${host}`)
    return Response.json({ error: "Origem nao autorizada." }, { status: 403 });
  return null;
}
