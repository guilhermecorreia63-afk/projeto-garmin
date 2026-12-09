import "server-only";
import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  scryptSync,
} from "node:crypto";
import {
  mkdirSync,
  openSync,
  readFileSync,
  writeFileSync,
  closeSync,
  linkSync,
  unlinkSync,
  existsSync,
  fsyncSync,
} from "node:fs";
import { dirname, join } from "node:path";

const VERSION = "v1";
const IV_LENGTH = 12;

function encryptionKey(secret?: string): Buffer {
  const configured = secret ?? process.env.ENCRYPTION_SECRET;
  if (configured) {
    if (Buffer.byteLength(configured, "utf8") < 32)
      throw new Error("ENCRYPTION_SECRET deve ter pelo menos 32 bytes.");
    // Scrypt transforma a senha/segredo configurado em uma chave AES de 256 bits.
    return scryptSync(configured, "coachpulse:garmin-api-key:v1", 32);
  }
  const url =
    process.env.TURSO_DATABASE_URL ||
    process.env.TURSO_URL ||
    process.env.CORREIOS_TURSO_URL;
  const local =
    !process.env.VERCEL &&
    process.env.NODE_ENV !== "production" &&
    (!url || url.startsWith("file:"));
  if (!local)
    throw new Error(
      "Configure ENCRYPTION_SECRET para bancos remotos ou ambientes de produção.",
    );
  const path = join(process.cwd(), ".coachpulse-key");
  mkdirSync(dirname(path), { recursive: true });
  try {
    const existing = readFileSync(path);
    if (existing.length !== 32)
      throw new Error("A chave local .coachpulse-key está inválida.");
    return existing;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  const temporary = join(
    dirname(path),
    `.coachpulse-key-${process.pid}-${randomBytes(16).toString("hex")}.tmp`,
  );
  const fd = openSync(temporary, "wx", 0o600);
  try {
    const value = randomBytes(32);
    writeFileSync(fd, value);
    fsyncSync(fd);
    // Publish only a fully written key; link is atomic and fails if a peer won the race.
    try {
      linkSync(temporary, path);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  } finally {
    closeSync(fd);
    try {
      unlinkSync(temporary);
    } catch {
      /* cleanup best effort */
    }
  }
  const value = readFileSync(path);
  if (value.length !== 32)
    throw new Error("A chave local .coachpulse-key está inválida.");
  return value;
}

export function encryptApiKey(value: string, secret?: string): string {
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(secret), iv);
  const ciphertext = Buffer.concat([
    cipher.update(value, "utf8"),
    cipher.final(),
  ]);
  return [
    VERSION,
    iv.toString("base64url"),
    cipher.getAuthTag().toString("base64url"),
    ciphertext.toString("base64url"),
  ].join(".");
}

export function decryptApiKey(envelope: string, secret?: string): string {
  const parts = envelope.split(".");
  if (parts.length !== 4 || parts[0] !== VERSION)
    throw new Error("Envelope de chave Garmin inválido ou não suportado.");
  const key = encryptionKey(secret);
  try {
    const [, ivText, tagText, dataText] = parts;
    const iv = Buffer.from(ivText, "base64url");
    const tag = Buffer.from(tagText, "base64url");
    if (iv.length !== IV_LENGTH || tag.length !== 16 || !dataText)
      throw new Error();
    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([
      decipher.update(Buffer.from(dataText, "base64url")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    if (
      !secret &&
      process.env.ENCRYPTION_SECRET &&
      existsSync(join(process.cwd(), ".coachpulse-key"))
    )
      throw new Error(
        "A chave não corresponde ao ENCRYPTION_SECRET configurado. Se ela foi salva com .coachpulse-key, recriptografe antes de trocar o segredo.",
      );
    throw new Error(
      "Não foi possível autenticar ou descriptografar a chave Garmin.",
    );
  }
}
