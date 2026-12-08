import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import { readBody, apiError, ApiError } from "@/lib/api-utils";
import { athleteView, resolveAthleteAccess } from "@/lib/access-links";
export const runtime = "nodejs";
const schema = z.object({
  code: z
    .string()
    .min(40)
    .max(64)
    .regex(/^[A-Za-z0-9_-]+$/),
});
function validOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  const url = new URL(request.url);
  const host =
    request.headers.get("x-forwarded-host") ||
    request.headers.get("host") ||
    url.host;
  const proto =
    request.headers.get("x-forwarded-proto") || url.protocol.slice(0, -1);
  return origin === `${proto}://${host}` || origin === process.env.APP_URL;
}
export async function POST(request: Request) {
  if (!validOrigin(request))
    return Response.json(
      { error: "Origem não autorizada." },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  try {
    const { code } = await readBody(request, schema);
    const access = await resolveAthleteAccess(code);
    if (!access)
      throw new ApiError(
        401,
        "Código inválido, expirado ou revogado. Solicite outro ao treinador.",
      );
    const view = await athleteView(code);
    if (!view)
      throw new ApiError(401, "Código inválido ou perfil indisponível.");
    const seconds = Math.max(
      0,
      Math.floor((Date.parse(access.expiresAt) - Date.now()) / 1000),
    );
    if (!seconds)
      throw new ApiError(
        401,
        "Este acesso expirou. Solicite outro ao treinador.",
      );
    const jar = await cookies();
    jar.set("coachpulse_athlete_access", code, {
      httpOnly: true,
      secure:
        process.env.VERCEL === "1" || process.env.NODE_ENV === "production",
      sameSite: "strict",
      path: "/",
      maxAge: seconds,
    });
    return Response.json(
      { ok: true, name: view.athlete?.name },
      {
        headers: {
          "Cache-Control": "no-store",
          "Referrer-Policy": "no-referrer",
        },
      },
    );
  } catch (error) {
    return apiError(error);
  }
}
export async function DELETE() {
  const response = NextResponse.json(
    { ok: true },
    { headers: { "Cache-Control": "no-store" } },
  );
  response.cookies.set("coachpulse_athlete_access", "", {
    httpOnly: true,
    secure: process.env.VERCEL === "1" || process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: 0,
  });
  return response;
}
