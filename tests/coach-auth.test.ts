import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import {
  coachAuthConfigured,
  checkLoginRateLimit,
  coachCookieName,
  createCoachSession,
  resetLoginRateLimitForTests,
  sameOriginRequest,
  verifyCoachPassword,
  verifyCoachSession,
} from "../src/lib/coach-auth";
import { POST as login } from "../src/app/api/auth/login/route";
const password = "synthetic-coach-password-with-more-than-16-bytes";
const sessionSecret = "synthetic-coach-session-secret-with-more-than-32-bytes";
const loginRequest = (
  body: unknown,
  origin = "https://coach.example",
  host = "coach.example",
) =>
  new Request("https://coach.example/api/auth/login", {
    method: "POST",
    headers: {
      origin,
      host,
      "content-type": "application/json",
      "x-forwarded-proto": "https",
    },
    body: JSON.stringify(body),
  });
beforeEach(() => {
  vi.stubEnv("VERCEL", "1");
  vi.stubEnv("COACH_ACCESS_PASSWORD", password);
  vi.stubEnv("COACH_SESSION_SECRET", sessionSecret);
  resetLoginRateLimitForTests();
});
afterEach(() => {
  vi.unstubAllEnvs();
  resetLoginRateLimitForTests();
});
describe("sessão de autenticação do treinador", () => {
  it("exige credenciais de produção fortes e não usa uma senha curta", () => {
    expect(coachAuthConfigured()).toBe(true);
    vi.stubEnv("COACH_ACCESS_PASSWORD", "short");
    expect(coachAuthConfigured()).toBe(false);
    vi.stubEnv("COACH_ACCESS_PASSWORD", password);
    vi.stubEnv("COACH_SESSION_SECRET", "short");
    expect(coachAuthConfigured()).toBe(false);
  });
  it("assina sessão com expiração, rejeitando adulteração ou sessão vencida", () => {
    const now = Date.parse("2026-12-09T12:00:00Z");
    const token = createCoachSession(now);
    expect(verifyCoachSession(token, now + 1000)).toBe(true);
    expect(verifyCoachSession(token, now + 9 * 60 * 60 * 1000)).toBe(false);
    expect(verifyCoachSession(`${token.slice(0, -1)}x`, now)).toBe(false);
    expect(verifyCoachSession(undefined, now)).toBe(false);
  });
  it("verifica senha com comparação constante e mesma origem para mutações", () => {
    expect(verifyCoachPassword(password)).toBe(true);
    expect(verifyCoachPassword(`${password}wrong`)).toBe(false);
    expect(sameOriginRequest(loginRequest({ password }))).toBe(true);
    expect(
      sameOriginRequest(loginRequest({ password }, "https://attacker.example")),
    ).toBe(false);
  });
  it("faz login e define cookie HTTP-only, seguro, same-site sem retornar a sessão", async () => {
    const response = await login(loginRequest({ password }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    const cookie = response.headers.get("set-cookie") || "";
    expect(cookie).toContain(`${coachCookieName}=`);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/Secure/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).not.toContain(password);
  });
  it("rejeita origem cruzada, senha incorreta e configuração ausente", async () => {
    expect(
      (await login(loginRequest({ password }, "https://attacker.example")))
        .status,
    ).toBe(403);
    expect(
      (await login(loginRequest({ password: "incorrect-coach-password-long" })))
        .status,
    ).toBe(401);
    vi.stubEnv("COACH_SESSION_SECRET", "");
    expect((await login(loginRequest({ password }))).status).toBe(503);
  });
  it("limita tentativas por IP e libera após a janela", () => {
    const request = loginRequest({ password });
    for (let i = 0; i < 8; i++)
      expect(checkLoginRateLimit(request, 1000 + i)).toBe(true);
    expect(checkLoginRateLimit(request, 1009)).toBe(false);
    expect(checkLoginRateLimit(request, 15 * 60_000 + 2000)).toBe(true);
  });
});
