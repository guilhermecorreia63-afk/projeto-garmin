import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("../src/lib/crypto", () => ({
  encryptApiKey: (v: string) => `encrypted:${v}`,
  decryptApiKey: (v: string) => v.replace("encrypted:", ""),
}));
vi.mock("../src/lib/db", () => ({
  database: vi.fn(),
  ensureAthletes: vi.fn(),
  getAthlete: vi.fn(),
  initializeDatabase: vi.fn(),
}));
vi.mock("../src/lib/providers/strava", async (original) => ({
  ...(await original<typeof import("../src/lib/providers/strava")>()),
  storeStravaWebhook: vi.fn(),
}));
vi.mock("../src/lib/providers/sync-strava", () => ({
  processStravaEvent: vi.fn(),
}));
import {
  stravaAuthorizeUrl,
  verifyStravaState,
} from "../src/lib/providers/strava";
import {
  GET as webhookGet,
  POST as webhookPost,
} from "../src/app/api/providers/strava/webhook/route";
import { ensureAthletes, getAthlete } from "../src/lib/db";

describe("adaptador Strava", () => {
  beforeEach(() => {
    process.env.STRAVA_CLIENT_ID = "1234";
    process.env.STRAVA_CLIENT_SECRET = "secret-for-tests";
    process.env.STRAVA_REDIRECT_URI =
      "http://localhost:8890/api/providers/strava/callback";
    process.env.STRAVA_WEBHOOK_VERIFY_TOKEN = "verify-token";
    process.env.STRAVA_WEBHOOK_CALLBACK_SECRET =
      "long-random-webhook-secret-test";
    process.env.STRAVA_SUBSCRIPTION_ID = "999";
    vi.mocked(ensureAthletes).mockResolvedValue(undefined);
    vi.mocked(getAthlete).mockResolvedValue({} as never);
  });

  it("assina state sem athlete id em claro e pede o escopo correto", () => {
    const { url, state } = stravaAuthorizeUrl("aluno-123", "nonce-random");
    const parsed = new URL(url);
    expect(parsed.origin).toBe("https://www.strava.com");
    expect(parsed.searchParams.get("scope")).toBe("activity:read_all");
    expect(state).not.toContain("aluno-123");
    expect(verifyStravaState(state, state)).toBe("aluno-123");
    expect(verifyStravaState(`${state}x`, state)).toBeNull();
  });

  it("valida o desafio webhook documentado", async () => {
    const response = await webhookGet(
      new Request(
        "http://localhost/api?key=long-random-webhook-secret-test&hub.mode=subscribe&hub.verify_token=verify-token&hub.challenge=challenge",
      ),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ "hub.challenge": "challenge" });
  });

  it("aceita eventos oficiais Strava após validação do payload", async () => {
    const body = JSON.stringify({
      object_type: "activity",
      aspect_type: "create",
      object_id: 1,
      owner_id: 2,
      event_time: 3,
      subscription_id: 999,
    });
    const accepted = await webhookPost(
      new Request("http://localhost/api?key=long-random-webhook-secret-test", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
      }),
    );
    expect(accepted.status).toBe(200);
  });
});
