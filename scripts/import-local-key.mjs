import { existsSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const destination = resolve(".env.local");
if (existsSync(destination)) {
  console.log(".env.local ja existe e foi preservado.");
} else {
  const key = process.env.GARMIN_PERSONAL_API_KEY || process.env.garmin_token;
  if (!key || /[\r\n\x22]/.test(key))
    throw new Error("Chave local ausente ou formato invalido.");
  writeFileSync(
    destination,
    `GARMIN_PERSONAL_API_KEY="${key.trim()}"\nTURSO_DATABASE_URL="file:coachpulse.db"\nATHLETE_TIMEZONE="America/Sao_Paulo"\n`,
    { flag: "wx", mode: 0o600 },
  );
  console.log(
    "Chave existente importada para .env.local sem exibir seu valor. Arquivo .env original preservado.",
  );
}
