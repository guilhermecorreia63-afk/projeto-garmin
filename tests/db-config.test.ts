import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const createClient = vi.hoisted(() =>
  vi.fn(() => ({ execute: vi.fn(), batch: vi.fn(), close: vi.fn() })),
);
vi.mock("@libsql/client", () => ({ createClient }));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
  vi.clearAllMocks();
});
beforeEach(() => vi.resetModules());
describe("seleção segura da conexão libSQL", () => {
  it("usa TURSO_URL e TURSO_TOKEN como aliases remotos", async () => {
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("TURSO_URL", "libsql://synthetic.example");
    vi.stubEnv("TURSO_TOKEN", "synthetic-token");
    const { database } = await import("../src/lib/db");
    database();
    expect(createClient).toHaveBeenCalledWith({
      url: "libsql://synthetic.example",
      authToken: "synthetic-token",
    });
  });
  it("prioriza os nomes canônicos se as variantes coexistirem", async () => {
    vi.stubEnv("TURSO_DATABASE_URL", "libsql://canonical.example");
    vi.stubEnv("TURSO_URL", "libsql://alias.example");
    vi.stubEnv("TURSO_AUTH_TOKEN", "canonical-token");
    vi.stubEnv("TURSO_TOKEN", "alias-token");
    const { database } = await import("../src/lib/db");
    database();
    expect(createClient).toHaveBeenCalledWith({
      url: "libsql://canonical.example",
      authToken: "canonical-token",
    });
  });
  it("impede fallback SQLite sob Vercel quando somente aliases locais estão definidos", async () => {
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("TURSO_URL", "file:local.db");
    vi.stubEnv("TURSO_DATABASE_URL", "");
    const { database } = await import("../src/lib/db");
    expect(() => database()).toThrow(/Configure um banco Turso remoto/);
    expect(createClient).not.toHaveBeenCalled();
  });
});
