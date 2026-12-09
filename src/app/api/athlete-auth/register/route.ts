import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, json } from "@/lib/api-utils";
import {
  sameOriginRequest,
  checkLoginRateLimit,
  athleteCookieName,
  athleteSessionMaxAge,
  createAthleteSession,
} from "@/lib/coach-auth";
import {
  registerAthleteAccount,
  AthleteAccountConflict,
} from "@/lib/athlete-accounts";
export const runtime = "nodejs";
const schema = z.object({
  inviteCode: z
    .string()
    .min(40)
    .max(64)
    .regex(/^[A-Za-z0-9_-]+$/),
  username: z
    .string()
    .trim()
    .min(3)
    .max(32)
    .regex(/^[\p{L}\p{N}._-]+$/u),
  password: z
    .string()
    .min(12, "Use uma senha com pelo menos 12 caracteres.")
    .max(128),
});
export async function POST(request: Request) {
  if (!sameOriginRequest(request))
    return json({ error: "Origem não autorizada." }, 403);
  if (!checkLoginRateLimit(request))
    return json(
      { error: "Muitas tentativas. Aguarde antes de tentar novamente." },
      429,
    );
  try {
    const body = await jsonBody(request);
    const account = await registerAthleteAccount(
      body.inviteCode,
      body.username,
      body.password,
    );
    if (!account)
      return json(
        { error: "Código de convite inválido, expirado ou revogado." },
        401,
      );
    const response = NextResponse.json(
      { ok: true },
      {
        headers: {
          "Cache-Control": "no-store",
          "Referrer-Policy": "no-referrer",
        },
      },
    );
    response.cookies.set(
      athleteCookieName,
      createAthleteSession(account.accountId, account.athleteId),
      {
        httpOnly: true,
        secure:
          process.env.VERCEL === "1" || process.env.NODE_ENV === "production",
        sameSite: "strict",
        path: "/",
        maxAge: athleteSessionMaxAge,
      },
    );
    response.cookies.set("coachpulse_athlete_access", "", {
      httpOnly: true,
      secure:
        process.env.VERCEL === "1" || process.env.NODE_ENV === "production",
      sameSite: "strict",
      path: "/",
      maxAge: 0,
    });
    return response;
  } catch (error) {
    if (error instanceof AthleteAccountConflict)
      return json({ error: error.message }, error.status);
    return apiError(error);
  }
}
async function jsonBody(request: Request) {
  const raw = await request.json();
  return schema.parse(raw);
}
