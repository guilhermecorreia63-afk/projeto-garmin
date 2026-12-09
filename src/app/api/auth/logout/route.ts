import { NextResponse } from "next/server";
import { coachCookieName, sameOriginRequest } from "@/lib/coach-auth";
export const runtime = "nodejs";
export async function POST(request: Request) {
  if (process.env.VERCEL && !sameOriginRequest(request))
    return Response.json({ error: "Origem não autorizada." }, { status: 403 });
  const response = NextResponse.json(
    { ok: true },
    { headers: { "Cache-Control": "no-store" } },
  );
  response.cookies.set(coachCookieName, "", {
    httpOnly: true,
    secure: process.env.VERCEL === "1" || process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return response;
}
