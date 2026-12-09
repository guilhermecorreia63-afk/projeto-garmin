import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createRequire } from "node:module";
import { chromium, expect } from "@playwright/test";
const require = createRequire(import.meta.url);
const project = resolve(import.meta.dirname, "..");
const parent = join(tmpdir(), "kilo");
mkdirSync(parent, { recursive: true });
const temporary = mkdtempSync(join(parent, "coachpulse-auth-"));
const source = `const next=require(${JSON.stringify(require.resolve("next"))});const app=next({dev:false,dir:${JSON.stringify(project)}});app.prepare().then(()=>{const server=require('http').createServer(app.getRequestHandler());server.listen(0,'localhost',()=>console.log('COACHPULSE_AUTH_PORT:'+server.address().port));});`;
const password = "synthetic-vercel-coach-password-never-a-production-secret";
const server = spawn(process.execPath, ["-e", source], {
  cwd: temporary,
  env: {
    ...process.env,
    VERCEL: "1",
    NODE_ENV: "production",
    COACH_ACCESS_PASSWORD: password,
    COACH_SESSION_SECRET: "synthetic-vercel-session-secret-more-than-32-bytes",
    TURSO_DATABASE_URL: `file:${join(temporary, "database.db").replace(/\\/g, "/")}`,
    TURSO_AUTH_TOKEN: "",
    GARMIN_PERSONAL_API_KEY: "",
    ENCRYPTION_SECRET: "synthetic-vercel-encryption-secret-more-than-32-bytes",
  },
  stdio: ["ignore", "pipe", "pipe"],
});
let browser;
try {
  const port = await new Promise((resolvePort, reject) => {
    let output = "",
      errors = "";
    const timeout = setTimeout(
      () =>
        reject(
          new Error(
            `Servidor Vercel simulado não iniciou. ${errors.slice(-1000)}`,
          ),
        ),
      60_000,
    );
    server.stdout.on("data", (chunk) => {
      output += chunk.toString();
      const match = /COACHPULSE_AUTH_PORT:(\d+)/.exec(output);
      if (match) {
        clearTimeout(timeout);
        resolvePort(match[1]);
      }
    });
    server.stderr.on("data", (chunk) => {
      errors += chunk.toString();
    });
    server.once("exit", () => {
      clearTimeout(timeout);
      reject(
        new Error(`Servidor Vercel simulado encerrou. ${errors.slice(-1000)}`),
      );
    });
  });
  const base = `http://localhost:${port}`;
  browser = await chromium.launch();
  const context = await browser.newContext();
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(base, { waitUntil: "networkidle" });
  await expect(
    page.getByRole("heading", { name: "Entrar no CoachPulse" }),
  ).toBeVisible();
  const denied = await context.request.get(`${base}/api/athletes`);
  assert.equal(denied.status(), 401);
  await page
    .getByLabel("Senha do treinador", { exact: true })
    .fill("senha-incorreta-que-nao-e-real");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page.locator(".coach-login-error")).toContainText("Senha incorreta");
  await page.getByLabel("Senha do treinador", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page.getByText(/Banco indisponível/)).toBeVisible();
  const protectedApi = await context.request.get(`${base}/api/athletes`);
  assert.notEqual(
    protectedApi.status(),
    401,
    "Sessão válida deve passar pela camada de autenticação",
  );
  assert.equal(
    protectedApi.status(),
    500,
    "Somente o acesso Turso remoto permanece ausente neste teste isolado",
  );
  const cookies = await context.cookies(base);
  const session = cookies.find(
    (cookie) => cookie.name === "coachpulse_coach_session",
  );
  assert.ok(session);
  assert.equal(session.httpOnly, true);
  assert.equal(session.secure, true);
  assert.equal(session.sameSite, "Lax");
  const logout = await context.request.post(`${base}/api/auth/logout`, {
    headers: { Origin: base },
  });
  assert.equal(logout.status(), 200);
  const after = await context.request.get(`${base}/api/athletes`);
  assert.equal(after.status(), 401);
  const csrf = await context.request.post(`${base}/api/auth/login`, {
    headers: {
      Origin: "https://evil.example",
      "Content-Type": "application/json",
    },
    data: { password },
  });
  assert.equal(csrf.status(), 403);
  assert.deepEqual(errors, []);
  console.log(
    "Auth E2E aprovado: login, sessão assinada, cookie seguro, autorização, logout e bloqueio CSRF.",
  );
} finally {
  await browser?.close();
  if (server.exitCode === null) {
    const ended = new Promise((resolveExit) =>
      server.once("exit", resolveExit),
    );
    server.kill();
    await ended;
  }
  await rm(temporary, {
    recursive: true,
    force: true,
    maxRetries: 10,
    retryDelay: 100,
  });
}
