import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

export const coachCookieName = "coachpulse_coach_session";
export const athleteCookieName = "coachpulse_athlete_session";
export const coachSessionMaxAge = 8 * 60 * 60;
export const athleteSessionMaxAge = 30 * 24 * 60 * 60;
export function coachAuthConfigured() {
  return (
    !!process.env.COACH_ACCESS_PASSWORD &&
    Buffer.byteLength(process.env.COACH_ACCESS_PASSWORD, "utf8") >= 16 &&
    !!process.env.COACH_SESSION_SECRET &&
    Buffer.byteLength(process.env.COACH_SESSION_SECRET, "utf8") >= 32
  );
}
function secret() {
  const value = process.env.COACH_SESSION_SECRET;
  if (!value || Buffer.byteLength(value, "utf8") < 32)
    throw new Error("Configure COACH_SESSION_SECRET com pelo menos 32 bytes.");
  return value;
}
function hmac(value: string) {
  return createHmac("sha256", secret()).update(value).digest();
}
function makeSession(payload: Record<string, string | number>) {
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${encoded}.${hmac(encoded).toString("base64url")}`;
}
function readSession(
  token: string | undefined | null,
  now = Date.now(),
): Record<string, unknown> | null {
  if (!token || token.length > 2048) return null;
  const parts = token.split(".");
  if (
    parts.length !== 2 ||
    !/^[A-Za-z0-9_-]+$/.test(parts[0]) ||
    !/^[A-Za-z0-9_-]+$/.test(parts[1])
  )
    return null;
  try {
    const signature = Buffer.from(parts[1], "base64url");
    const expected = hmac(parts[0]);
    if (
      signature.length !== expected.length ||
      !timingSafeEqual(signature, expected)
    )
      return null;
    const payload = JSON.parse(
      Buffer.from(parts[0], "base64url").toString("utf8"),
    );
    if (
      payload.v !== 1 ||
      !Number.isFinite(payload.iat) ||
      !Number.isFinite(payload.exp) ||
      payload.iat > now + 30_000 ||
      payload.exp <= now
    )
      return null;
    return payload;
  } catch {
    return null;
  }
}
export function verifyCoachPassword(value: string) {
  const expected = process.env.COACH_ACCESS_PASSWORD;
  if (!expected || Buffer.byteLength(expected, "utf8") < 16) return false;
  const actualHash = hmac(value),
    expectedHash = hmac(expected);
  return timingSafeEqual(actualHash, expectedHash);
}
export function createCoachSession(now = Date.now()) {
  return makeSession({
    v: 1,
    role: "coach",
    sub: "coach",
    iat: now,
    exp: now + coachSessionMaxAge * 1000,
  });
}
export function verifyCoachSession(
  token: string | undefined | null,
  now = Date.now(),
) {
  const payload = readSession(token, now);
  return (
    !!payload &&
    payload.role === "coach" &&
    payload.sub === "coach" &&
    Number(payload.exp) - Number(payload.iat) <= coachSessionMaxAge * 1000
  );
}
export function createAthleteSession(
  accountId: string,
  athleteId: string,
  now = Date.now(),
) {
  return makeSession({
    v: 1,
    role: "athlete",
    sub: accountId,
    athleteId,
    iat: now,
    exp: now + athleteSessionMaxAge * 1000,
  });
}
export function verifyAthleteSession(
  token: string | undefined | null,
  now = Date.now(),
): { accountId: string; athleteId: string;issuedAt:number } | null {
  const payload = readSession(token, now);
  if (
    !payload ||
    payload.role !== "athlete" ||
    typeof payload.sub !== "string" ||
    typeof payload.athleteId !== "string" ||
    Number(payload.exp) - Number(payload.iat) > athleteSessionMaxAge * 1000
  )
    return null;
  return { accountId: payload.sub, athleteId: payload.athleteId,issuedAt:Number(payload.iat) };
}
export function coachCookieToken(request: Request) {
  const header = request.headers.get("cookie") || "";
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    if (part.slice(0, index).trim() === coachCookieName) {
      try {
        return decodeURIComponent(part.slice(index + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}
export function coachRequestAuthorized(request: Request) {
  return verifyCoachSession(coachCookieToken(request));
}
export function athleteCookieToken(request: Request) {
  const header = request.headers.get("cookie") || "";
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    if (part.slice(0, index).trim() === athleteCookieName) {
      try {
        return decodeURIComponent(part.slice(index + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}
export function athleteRequestSession(request: Request) {
  return verifyAthleteSession(athleteCookieToken(request));
}
export function sameOriginRequest(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }
  const host =
    request.headers.get("x-forwarded-host") ||
    request.headers.get("host") ||
    new URL(request.url).host;
  const protocol =
    request.headers.get("x-forwarded-proto") ||
    new URL(request.url).protocol.slice(0, -1);
  return origin === `${protocol}://${host}` || origin === process.env.APP_URL;
}
const loginAttempts = new Map<string, { count: number; resetAt: number }>();
export function checkLoginRateLimit(request: Request, now = Date.now()) {
  const ip = (
    request.headers.get("x-forwarded-for") ||
    request.headers.get("x-real-ip") ||
    "unknown"
  )
    .split(",")[0]
    .trim();
  const old = loginAttempts.get(ip);
  if (!old || old.resetAt <= now) {
    loginAttempts.set(ip, { count: 1, resetAt: now + 15 * 60_000 });
    return true;
  }
  if (old.count >= 8) return false;
  old.count++;
  if (loginAttempts.size > 1000)
    for (const [key, value] of loginAttempts)
      if (value.resetAt <= now) loginAttempts.delete(key);
  return true;
}
export function clearLoginRateLimit(request: Request) {
  const ip = (
    request.headers.get("x-forwarded-for") ||
    request.headers.get("x-real-ip") ||
    "unknown"
  )
    .split(",")[0]
    .trim();
  loginAttempts.delete(ip);
}
export function resetLoginRateLimitForTests() {
  loginAttempts.clear();
}
