import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import { apiError, json, readBody } from "@/lib/api-utils";
import {
  sameOriginRequest,
  checkLoginRateLimit,
  athleteCookieName,
  athleteSessionMaxAge,
  createAthleteSession,
} from "@/lib/coach-auth";
import {
  AthleteAccountConflict,
  registerAthleteAccount,
} from "@/lib/athlete-accounts";
export const runtime = "nodejs";
const schema = z.object({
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
    const token = (await cookies()).get("coachpulse_athlete_access")?.value;
    if (!token)
      return json(
        {
          error:
            "A sessão de convite expirou. Entre novamente pelo link individual do treinador.",
        },
        401,
      );
    const { username, password } = await readBody(request, schema);
    const account = await registerAthleteAccount(token, username, password);
    if (!account)
      return json(
        { error: "Este convite expirou ou não permite criar uma conta." },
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
