import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import {
  classifyDatabaseError,
  runtimeDatabaseConfiguration,
} from "../src/lib/runtime-diagnostics";
afterEach(() => vi.unstubAllEnvs());
describe("diagnosticos sem segredos do banco", () => {
  it("indica apenas presença, origem e comprimento mínimo das variáveis", () => {
    vi.stubEnv("TURSO_DATABASE_URL", "");
    vi.stubEnv("CORREIOS_TURSO_URL", "libsql://private.invalid");
    vi.stubEnv("TURSO_AUTH_TOKEN", "");
    vi.stubEnv("CORREIOS_TURSO_TOKEN", "synthetic-token");
    vi.stubEnv("ENCRYPTION_SECRET", "short");
    const config = runtimeDatabaseConfiguration();
    expect(config).toMatchObject({
      databaseKind: "remote",
      urlVariable: "CORREIOS_TURSO_URL",
      authTokenVariable: "CORREIOS_TURSO_TOKEN",
      encryptionSecretConfigured: true,
      encryptionSecretLengthValid: false,
    });
    expect(JSON.stringify(config)).not.toContain("private.invalid");
    expect(JSON.stringify(config)).not.toContain("synthetic-token");
  });
  it("classifica causas sem devolver mensagem ou segredo do erro", () => {
    expect(
      classifyDatabaseError(
        new Error("TURSO_AUTH_TOKEN=secret invalid authorization"),
      ),
    ).toBe("TURSO_AUTHENTICATION_FAILED");
    expect(
      classifyDatabaseError(
        new Error("ENCRYPTION_SECRET does not match .coachpulse-key"),
      ),
    ).toBe("ENCRYPTION_SECRET_MISSING_OR_INVALID");
    expect(
      classifyDatabaseError(
        new Error("https://private.db.internal connection timeout"),
      ),
    ).toBe("TURSO_CONNECTION_FAILED");
  });
  it("diferencia segredo de criptografia divergente", () => {
    expect(
      classifyDatabaseError(
        new Error("A chave não corresponde ao ENCRYPTION_SECRET configurado"),
      ),
    ).toBe("ENCRYPTION_KEY_MISMATCH");
  });
});
