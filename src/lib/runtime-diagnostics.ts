import "server-only";

type SafeError = Error & {
  code?: unknown;
  cause?: { code?: unknown } | unknown;
};
export function runtimeDatabaseConfiguration() {
  const primary = process.env.TURSO_DATABASE_URL,
    alias = process.env.TURSO_URL,
    legacy = process.env.CORREIOS_TURSO_URL,
    url = primary || alias || legacy || "";
  return {
    databaseUrlConfigured: !!url,
    databaseKind: !url
      ? "missing"
      : /^(libsql|https?):\/\//i.test(url)
        ? "remote"
        : "local-file",
    urlVariable: primary
      ? "TURSO_DATABASE_URL"
      : alias
        ? "TURSO_URL"
        : legacy
          ? "CORREIOS_TURSO_URL"
          : "missing",
    authTokenConfigured: !!(
      process.env.TURSO_AUTH_TOKEN ||
      process.env.TURSO_TOKEN ||
      process.env.CORREIOS_TURSO_TOKEN
    ),
    authTokenVariable: process.env.TURSO_AUTH_TOKEN
      ? "TURSO_AUTH_TOKEN"
      : process.env.TURSO_TOKEN
        ? "TURSO_TOKEN"
        : process.env.CORREIOS_TURSO_TOKEN
          ? "CORREIOS_TURSO_TOKEN"
          : "missing",
    encryptionSecretConfigured: !!process.env.ENCRYPTION_SECRET,
    encryptionSecretLengthValid:
      !!process.env.ENCRYPTION_SECRET &&
      Buffer.byteLength(process.env.ENCRYPTION_SECRET, "utf8") >= 32,
  };
}
export function classifyDatabaseError(error: unknown) {
  const e = error as SafeError;
  const message = typeof e?.message === "string" ? e.message.toLowerCase() : "";
  const code =
    typeof e?.code === "string"
      ? e.code.toLowerCase()
      : typeof e?.cause === "object" &&
          e.cause &&
          "code" in e.cause &&
          typeof e.cause.code === "string"
        ? e.cause.code.toLowerCase()
        : "";
  if (
    message.includes("não corresponde") ||
    message.includes("nao corresponde") ||
    message.includes("authenticate") ||
    message.includes("authentication tag")
  )
    return "ENCRYPTION_KEY_MISMATCH";
  if (
    message.includes("encryption_secret") ||
    message.includes(".coachpulse-key")
  )
    return "ENCRYPTION_SECRET_MISSING_OR_INVALID";
  if (/auth|token|unauthori[sz]|forbidden/.test(`${message} ${code}`))
    return "TURSO_AUTHENTICATION_FAILED";
  if (
    /connect|connection|dns|resolve|socket|timeout|network|fetch/.test(
      `${message} ${code}`,
    )
  )
    return "TURSO_CONNECTION_FAILED";
  if (/sqlite|libsql|schema|migration|pragma|sql/.test(`${message} ${code}`))
    return "TURSO_SCHEMA_OR_QUERY_FAILED";
  return `DATABASE_INITIALIZATION_FAILED${
    e?.name
      ? `_${String(e.name)
          .replace(/[^A-Za-z0-9]/g, "")
          .slice(0, 32)
          .toUpperCase()}`
      : ""
  }`;
}
