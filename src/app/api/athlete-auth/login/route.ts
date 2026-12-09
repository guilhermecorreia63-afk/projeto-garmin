import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, json, readBody } from "@/lib/api-utils";
import {
  sameOriginRequest,
  checkLoginRateLimit,
  clearLoginRateLimit,
  athleteCookieName,
  athleteSessionMaxAge,
  createAthleteSession,
} from "@/lib/coach-auth";
import { loginAthleteAccount } from "@/lib/athlete-accounts";
export const runtime = "nodejs";
const schema = z.object({
  username: z.string().trim().min(3).max(32),
  password: z.string().min(1).max(128),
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
    const input = await readBody(request, schema);
    const account = await loginAthleteAccount(input.username, input.password);
    if (!account) return json({ error: "Usuário ou senha incorretos." }, 401);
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
    return apiError(error);
  }
}
