import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const execute = vi.hoisted(() => vi.fn());
const db = vi.hoisted(() => ({
  database: vi.fn(() => ({ execute })),
  ensureAthletes: vi.fn(),
  getAthlete: vi.fn(),
  initializeDatabase: vi.fn(),
}));
vi.mock("../src/lib/db", () => db);
import { encryptApiKey } from "../src/lib/crypto";

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv(
    "ENCRYPTION_SECRET",
    "synthetic-test-encryption-secret-long-enough-for-strava",
  );
  vi.stubEnv("STRAVA_CLIENT_ID", "test-client-id");
  vi.stubEnv("STRAVA_CLIENT_SECRET", "test-client-secret");
  vi.stubEnv(
    "STRAVA_REDIRECT_URI",
    "http://localhost:8890/api/providers/strava/callback",
  );
  db.getAthlete.mockResolvedValue({ profile: { id: "athlete-test" } });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
});
describe("credenciais Strava protegidas por atleta", () => {
  it("troca authorization code e persiste somente access/refresh tokens cifrados", async () => {
    const access = "synthetic-access-token-value-not-real";
    const refresh = "synthetic-refresh-token-value-not-real";
    const fetch = vi.fn().mockResolvedValue(
      Response.json({
        access_token: access,
        refresh_token: refresh,
        expires_at: 1_900_000_000,
        scope: "read,activity:read,activity:read_all",
        athlete: { id: 123 },
      }),
    );
    vi.stubGlobal("fetch", fetch);
    const { exchangeStravaCode } = await import("../src/lib/providers/strava");
    await exchangeStravaCode("synthetic-code", "athlete-test");
    const [call] = execute.mock.calls;
    expect(call[0].sql).toContain("ON CONFLICT(athlete_id,provider)");
    expect(call[0].args[2]).toMatch(/^v1\./);
    expect(call[0].args[3]).toMatch(/^v1\./);
    expect(call[0].args[2]).not.toContain(access);
    expect(call[0].args[3]).not.toContain(refresh);
    expect(call[0].args[4]).toBe(1_900_000_000);
    expect(call[0].args[5]).toContain("activity:read_all");
    expect(fetch.mock.calls[0][0]).toBe("https://www.strava.com/oauth/token");
    expect(fetch.mock.calls[0][1].redirect).toBeUndefined();
  });
  it("renova token expirado sem expor credenciais na resposta e usa Bearer apenas no backend", async () => {
    execute.mockResolvedValueOnce({
      rows: [
        {
          id: "conn-test",
          scopes: JSON.stringify(["activity:read_all"]),
          access_token_encrypted: encryptApiKey(
            "synthetic-expired-access-token",
          ),
          refresh_token_encrypted: encryptApiKey(
            "synthetic-refresh-token-private",
          ),
          expires_at: 1,
        },
      ],
    });
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({
          access_token: "synthetic-new-access-token-private",
          refresh_token: "synthetic-new-refresh-token-private",
          expires_at: 1_900_000_000,
        }),
      )
      .mockResolvedValueOnce(Response.json([{ id: 42 }]));
    vi.stubGlobal("fetch", fetch);
    const { stravaGet } = await import("../src/lib/providers/strava");
    await expect(
      stravaGet("conn-test", "/api/v3/athlete/activities?per_page=1&page=1"),
    ).resolves.toEqual([{ id: 42 }]);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[1][1].headers.Authorization).toBe(
      "Bearer synthetic-new-access-token-private",
    );
    const update = execute.mock.calls[1][0];
    expect(update.sql).toContain("UPDATE provider_connections");
    expect(update.args[0]).toMatch(/^v1\./);
    expect(update.args[1]).toMatch(/^v1\./);
    expect(JSON.stringify(update)).not.toContain(
      "synthetic-new-access-token-private",
    );
  });
  it("nega escopo ausente e paths fora da API Strava allowlist", async () => {
    execute.mockResolvedValue({
      rows: [
        {
          id: "conn-test",
          scopes: "[]",
          access_token_encrypted: encryptApiKey("synthetic-access-token"),
          refresh_token_encrypted: encryptApiKey("synthetic-refresh-token"),
          expires_at: 1_900_000_000,
        },
      ],
    });
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const { stravaGet } = await import("../src/lib/providers/strava");
    await expect(
      stravaGet("conn-test", "/api/v3/athlete/activities"),
    ).rejects.toThrow("Escopo Strava ausente");
    await expect(
      stravaGet("conn-test", "//evil.example/steal"),
    ).rejects.toThrow("Recurso Strava inválido");
    expect(fetch).not.toHaveBeenCalled();
  });
});
