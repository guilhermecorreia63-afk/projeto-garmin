import { describe, expect, it, vi } from "vitest";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
vi.mock("server-only", () => ({}));
import { decryptApiKey, encryptApiKey } from "../src/lib/crypto";

describe("crypto de credenciais Garmin", () => {
  const secret = "teste-local-nao-secreto-com-mais-de-32-bytes";
  it("criptografa com envelope versionado e descriptografa sem perder bytes", () => {
    const envelope = encryptApiKey("chave-sintetica-123", secret);
    expect(envelope.split(".")[0]).toBe("v1");
    expect(envelope).not.toContain("chave-sintetica-123");
    expect(decryptApiKey(envelope, secret)).toBe("chave-sintetica-123");
    expect(encryptApiKey("chave-sintetica-123", secret)).not.toBe(envelope);
  });
  it("rejeita segredo insuficiente, envelope inválido e alteração autenticada", () => {
    expect(() => encryptApiKey("x", "curto")).toThrow(/32 bytes/);
    expect(() => decryptApiKey("v2.invalid.invalid.invalid", secret)).toThrow(
      /inválido/,
    );
    const envelope = encryptApiKey("valor-sintetico", secret).split(".");
    envelope[2] = `${envelope[2][0] === "A" ? "B" : "A"}${envelope[2].slice(1)}`;
    expect(() => decryptApiKey(envelope.join("."), secret)).toThrow(
      /autenticar/,
    );
    expect(() =>
      decryptApiKey(encryptApiKey("x", secret), `${secret}diferente`),
    ).toThrow(/autenticar/);
  });
  it("mantém a chave local após reinicialização e recusa fallback em banco remoto", () => {
    const previousCwd = process.cwd();
    const previousSecret = process.env.ENCRYPTION_SECRET;
    const previousUrl = process.env.TURSO_DATABASE_URL;
    const previousAliasUrl = process.env.CORREIOS_TURSO_URL;
    const parent = join(tmpdir(), "kilo");
    mkdirSync(parent, { recursive: true });
    const dir = mkdtempSync(join(parent, "coachpulse-crypto-"));
    try {
      process.chdir(dir);
      delete process.env.ENCRYPTION_SECRET;
      process.env.TURSO_DATABASE_URL = "file:local-test.db";
      const envelope = encryptApiKey("chave-local-sintetica");
      expect(readFileSync(join(dir, ".coachpulse-key"))).toHaveLength(32);
      expect(decryptApiKey(envelope)).toBe("chave-local-sintetica");
      process.env.ENCRYPTION_SECRET = secret;
      expect(() => decryptApiKey(envelope)).toThrow(/coachpulse-key/);
      delete process.env.ENCRYPTION_SECRET;
      process.env.TURSO_DATABASE_URL = "libsql://example.invalid";
      expect(() => encryptApiKey("não deve gravar")).toThrow(
        /ENCRYPTION_SECRET/,
      );
      delete process.env.TURSO_DATABASE_URL;
      process.env.CORREIOS_TURSO_URL = "libsql://example.invalid";
      expect(() => encryptApiKey("não deve gravar pelo alias")).toThrow(
        /ENCRYPTION_SECRET/,
      );
    } finally {
      process.chdir(previousCwd);
      if (previousSecret === undefined) delete process.env.ENCRYPTION_SECRET;
      else process.env.ENCRYPTION_SECRET = previousSecret;
      if (previousUrl === undefined) delete process.env.TURSO_DATABASE_URL;
      else process.env.TURSO_DATABASE_URL = previousUrl;
      if (previousAliasUrl === undefined) delete process.env.CORREIOS_TURSO_URL;
      else process.env.CORREIOS_TURSO_URL = previousAliasUrl;
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
