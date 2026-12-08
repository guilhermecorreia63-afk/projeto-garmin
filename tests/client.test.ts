import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
});
describe("cliente Garmin no servidor", () => {
  it("lê o original somente no backend com Bearer e bloqueia redirecionamentos", async () => {
    const bytes = new Uint8Array([80, 75, 3, 4, 1, 2, 3]);
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response("synthetic-token"))
      .mockResolvedValueOnce(new Response(bytes));
    vi.stubGlobal("fetch", fetch);
    const { createGarminClient } = await import("../src/lib/garmin/client");
    const result =
      await createGarminClient("synthetic-key").downloadOriginal("12345");
    expect(result).toEqual(bytes);
    expect(fetch.mock.calls[1][0]).toBe(
      "https://personal.connectapi.garmin.com/download-service/files/activity/12345",
    );
    expect(fetch.mock.calls[1][1].headers.Authorization).toBe(
      "Bearer synthetic-token",
    );
    expect(fetch.mock.calls[1][1].redirect).toBe("error");
  });
  it("recusa originais acima do limite e identificadores que escapem da rota autorizada", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response("synthetic-token"))
      .mockResolvedValueOnce(
        new Response(new Uint8Array([1]), {
          headers: { "content-length": String(26 * 1024 * 1024) },
        }),
      );
    vi.stubGlobal("fetch", fetch);
    const { createGarminClient } = await import("../src/lib/garmin/client");
    const client = createGarminClient("synthetic-key");
    await expect(client.downloadOriginal("123")).rejects.toMatchObject({
      status: 413,
    });
    expect(fetch).toHaveBeenCalledTimes(2);
    await expect(
      client.downloadOriginal("../../invalid"),
    ).rejects.toMatchObject({ status: 400 });
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it("sem chave informa configuracao e nao faz chamada de rede", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const { createGarminClient } = await import("../src/lib/garmin/client");
    const { get: garminGet } = createGarminClient("");
    await expect(
      garminGet(
        "/usersummary-service/usersummary/daily?calendarDate=2026-11-13",
      ),
    ).rejects.toThrow("Cadastre a chave Garmin");
    expect(fetch).not.toHaveBeenCalled();
  });
  it("troca chave por token, usa Bearer e reutiliza token somente em memoria", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response("synthetic-token"))
      .mockResolvedValueOnce(Response.json([]))
      .mockResolvedValueOnce(Response.json([]));
    vi.stubGlobal("fetch", fetch);
    const { createGarminClient } = await import("../src/lib/garmin/client");
    const { get: garminGet } = createGarminClient("synthetic-key");
    await garminGet("/activitylist-service/activities/search/activities");
    await garminGet("/sleep-service/sleep/dailySleep?date=2026-11-13");
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(fetch.mock.calls[0][1].headers.Authorization).toBe(
      "ApiKey synthetic-key",
    );
    expect(fetch.mock.calls[1][1].headers.Authorization).toBe(
      "Bearer synthetic-token",
    );
    expect(fetch.mock.calls[1][1].redirect).toBe("error");
  });
  it("rate limit nao vaza payload remoto e nao tenta repetidamente", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response("synthetic-token"))
      .mockResolvedValueOnce(
        new Response("private upstream payload", { status: 429 }),
      );
    vi.stubGlobal("fetch", fetch);
    const { createGarminClient } = await import("../src/lib/garmin/client");
    const { get: garminGet } = createGarminClient("synthetic-key");
    await expect(
      garminGet("/activitylist-service/activities/search/activities"),
    ).rejects.toThrow("Limite Garmin atingido");
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it("isola tokens entre alunos e entre rotacoes de chave", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response("token-a"))
      .mockResolvedValueOnce(Response.json([]))
      .mockResolvedValueOnce(new Response("token-b"))
      .mockResolvedValueOnce(Response.json([]));
    vi.stubGlobal("fetch", fetch);
    const { createGarminClient } = await import("../src/lib/garmin/client");
    await createGarminClient("key-a").get("/activities");
    await createGarminClient("key-b").get("/activities");
    expect(fetch.mock.calls[0][1].headers.Authorization).toBe("ApiKey key-a");
    expect(fetch.mock.calls[1][1].headers.Authorization).toBe("Bearer token-a");
    expect(fetch.mock.calls[2][1].headers.Authorization).toBe("ApiKey key-b");
    expect(fetch.mock.calls[3][1].headers.Authorization).toBe("Bearer token-b");
  });
});
