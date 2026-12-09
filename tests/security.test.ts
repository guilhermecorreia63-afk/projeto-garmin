import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { localOnly } from "../src/lib/security";
import { createCoachSession, coachCookieName } from "../src/lib/coach-auth";

afterEach(() => vi.unstubAllEnvs());
describe("protecao do piloto local", () => {
  it("aceita localhost e 127.0.0.1 sem depender da URL interna do Next", () => {
    const request = new Request("http://localhost:8889/api/sync", {
      headers: { host: "127.0.0.1:8889", origin: "http://127.0.0.1:8889" },
    });
    expect(localOnly(request)).toBeNull();
  });
  it("bloqueia origem externa e host externo para impedir CSRF e DNS rebinding", () => {
    expect(
      localOnly(
        new Request("http://localhost:8889/api/sync", {
          headers: { host: "localhost:8889", origin: "https://evil.example" },
        }),
      )?.status,
    ).toBe(403);
    expect(
      localOnly(new Request("http://evil.example/api/dashboard"))?.status,
    ).toBe(403);
    expect(
      localOnly(
        new Request("http://localhost:8889/api/dashboard", {
          headers: { host: "localhost:8889@evil.example" },
        }),
      )?.status,
    ).toBe(403);
  });
  it("bloqueia deploy Vercel sem autenticacao de plataforma", () => {
    vi.stubEnv("VERCEL", "1");
    expect(
      localOnly(new Request("http://localhost:8889/api/dashboard"))?.status,
    ).toBe(503);
    vi.stubEnv("COACH_ACCESS_PASSWORD", "synthetic-coach-password-at-least-16");
    vi.stubEnv(
      "COACH_SESSION_SECRET",
      "synthetic-coach-session-secret-at-least-32-bytes",
    );
    expect(
      localOnly(new Request("https://coach.example/api/dashboard"))?.status,
    ).toBe(401);
    const authenticated = new Request("https://coach.example/api/dashboard", {
      headers: { cookie: `${coachCookieName}=${createCoachSession()}` },
    });
    expect(localOnly(authenticated)).toBeNull();
    const crossSite = new Request("https://coach.example/api/athletes", {
      method: "POST",
      headers: {
        host: "coach.example",
        origin: "https://evil.example",
        cookie: `${coachCookieName}=${createCoachSession()}`,
      },
    });
    expect(localOnly(crossSite)?.status).toBe(403);
  });
});
