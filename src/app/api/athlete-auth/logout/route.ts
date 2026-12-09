import { NextResponse } from "next/server";
import { athleteCookieName, sameOriginRequest } from "@/lib/coach-auth";
export const runtime = "nodejs";
export async function POST(request: Request) {
  if (!sameOriginRequest(request))
    return Response.json({ error: "Origem não autorizada." }, { status: 403 });
  const response = NextResponse.json(
    { ok: true },
    { headers: { "Cache-Control": "no-store" } },
  );
  response.cookies.set(athleteCookieName, "", {
    httpOnly: true,
    secure: process.env.VERCEL === "1" || process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: 0,
  });
  response.cookies.set("coachpulse_athlete_access", "", {
    httpOnly: true,
    secure: process.env.VERCEL === "1" || process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: 0,
  });
  return response;
}
