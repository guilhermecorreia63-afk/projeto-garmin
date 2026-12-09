import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiError, apiError, json, readBody } from "@/lib/api-utils";
import {
  checkLoginRateLimit,
  clearLoginRateLimit,
  coachAuthConfigured,
  coachCookieName,
  coachSessionMaxAge,
  createCoachSession,
  sameOriginRequest,
  verifyCoachPassword,
} from "@/lib/coach-auth";
export const runtime = "nodejs";
const schema = z.object({ password: z.string().min(1).max(512) });
export async function POST(request: Request) {
  if (!sameOriginRequest(request))
    return json({ error: "Origem não autorizada." }, 403);
  if (!checkLoginRateLimit(request))
    return json({ error: "Muitas tentativas. Aguarde 15 minutos." }, 429);
  if (!coachAuthConfigured())
    return json(
      {
        error:
          "Login não configurado. Defina COACH_ACCESS_PASSWORD e COACH_SESSION_SECRET no ambiente Vercel.",
      },
      503,
    );
  try {
    const { password } = await readBody(request, schema);
    if (!verifyCoachPassword(password))
      return json({ error: "Senha incorreta." }, 401);
    clearLoginRateLimit(request);
    const response = NextResponse.json(
      { ok: true },
      {
        headers: {
          "Cache-Control": "no-store",
          "Referrer-Policy": "no-referrer",
        },
      },
    );
    response.cookies.set(coachCookieName, createCoachSession(), {
      httpOnly: true,
      secure:
        process.env.VERCEL === "1" || process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: coachSessionMaxAge,
    });
    return response;
  } catch (error) {
    if (error instanceof ApiError) return apiError(error);
    return apiError(error);
  }
}
