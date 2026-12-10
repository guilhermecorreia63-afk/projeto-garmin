import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createRequire } from "node:module";
import { chromium, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { createClient } from "@libsql/client";

const require = createRequire(import.meta.url);
const project = resolve(import.meta.dirname, "..");
const parent = join(tmpdir(), "kilo");
mkdirSync(parent, { recursive: true });
const temporary = mkdtempSync(join(parent, "coachpulse-browser-"));
const source = `const next=require(${JSON.stringify(require.resolve("next"))});const app=next({dev:false,dir:${JSON.stringify(project)}});app.prepare().then(()=>{const server=require('http').createServer(app.getRequestHandler());server.listen(0,'localhost',()=>console.log('COACHPULSE_TEST_PORT:'+server.address().port));});`;
const server = spawn(process.execPath, ["-e", source], {
  cwd: temporary,
  env: {
    ...process.env,
    VERCEL: "",
    NODE_ENV: "production",
    TURSO_DATABASE_URL: `file:${join(temporary, "test.db").replace(/\\/g, "/")}`,
    GARMIN_PERSONAL_API_KEY: "",
    garmin_token: "",
    ENCRYPTION_SECRET: "isolated-browser-test-secret-not-a-real-encryption-key",
  },
  stdio: ["ignore", "pipe", "pipe"],
});
let browser;
let seedDb;
try {
  const port = await new Promise((resolvePort, reject) => {
    let errorOutput = "";
    const diagnostic = () =>
      errorOutput
        .slice(-2000)
        .replace(
          /\b(?:TURSO_AUTH_TOKEN|COACH_SESSION_SECRET|COACH_ACCESS_PASSWORD|ENCRYPTION_SECRET|GARMIN_PERSONAL_API_KEY)\b[^\s]*/gi,
          "[secret redacted]",
        )
        .replace(/(?:libsql|https?):\/\/[^\s]+/gi, "[database URL redacted]");
    const timeout = setTimeout(
      () =>
        reject(
          new Error(
            "Servidor de teste nao ficou pronto. Execute npm run build antes.",
          ),
        ),
      60000,
    );
    let output = "";
    server.stdout.on("data", (chunk) => {
      output += chunk.toString();
      const match = /COACHPULSE_TEST_PORT:(\d+)/.exec(output);
      if (match) {
        clearTimeout(timeout);
        resolvePort(match[1]);
      }
    });
    server.stderr.on("data", (chunk) => {
      errorOutput += chunk.toString();
    });
    server.once("exit", () => {
      clearTimeout(timeout);
      reject(
        new Error(
          `Servidor de teste terminou antes de iniciar. ${diagnostic()}`,
        ),
      );
    });
  });
  const base = `http://localhost:${port}`;
  browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    timezoneId: "America/Sao_Paulo",
    permissions: ["clipboard-read", "clipboard-write"],
  });
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", (e) => pageErrors.push(e.message));
  await page.goto(`${base}/?tab=coach`, { waitUntil: "networkidle" });
  await page
    .getByRole("button", { name: "Cadastrar atleta", exact: true })
    .first()
    .click();
  await expect(page.getByRole("dialog", { name: "Novo atleta" })).toBeVisible();
  const form = page.getByRole("dialog", { name: "Novo atleta" });
  await page
    .getByRole("dialog")
    .getByLabel("Nome completo", { exact: true })
    .fill("Aluno Piloto E2E");
  await form.getByLabel("E-mail", { exact: true }).fill("piloto@example.test");
  await form.getByLabel("WhatsApp", { exact: true }).fill("+55 11 99999-1234");
  await page
    .getByRole("dialog")
    .getByLabel("Nome da prova", { exact: true })
    .fill("Prova de Apresentação");
  await form.getByLabel("Data", { exact: true }).fill("2027-04-25");
  await form.getByLabel("Distância (km)", { exact: true }).fill("21.1");
  await form.getByLabel("Pace alvo (min/km)", { exact: true }).fill("5:30");
  await page
    .getByRole("dialog")
    .getByLabel("Terça: modalidade", { exact: true })
    .selectOption("Força");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Cadastrar atleta", exact: true })
    .click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  const list = await (await context.request.get(`${base}/api/athletes`)).json();
  const profile = list.athletes.find((a) => a.name === "Aluno Piloto E2E");
  assert.ok(profile);
  assert.equal(profile.connectionLabel, "Desconectado");
  assert.ok(!JSON.stringify(list).includes("synthetic-browser-garmin-key"));
  await page.goto(`${base}/alunos/${profile.id}`, { waitUntil: "networkidle" });
  await expect(
    page.getByRole("heading", { name: "Aluno Piloto E2E", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Prova de Apresentação", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Editar perfil", exact: true })
    .click();
  await expect(
    page.getByLabel("Chave de conexão", { exact: true }),
  ).toHaveValue("");
  await page
    .getByLabel("Nome completo", { exact: true })
    .fill("Aluno Piloto Atualizado");
  await page
    .getByRole("button", { name: "Salvar alterações", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Aluno Piloto Atualizado", exact: true }),
  ).toBeVisible();
  await page
    .getByPlaceholder("Registre uma observação da consulta...")
    .fill("Consulta de teste: ajustamos a rotina de treinos.");
  await page
    .getByRole("button", { name: "Registrar nota", exact: true })
    .click();
  await expect(
    page.getByText("Consulta de teste: ajustamos a rotina de treinos.", {
      exact: true,
    }),
  ).toBeVisible();
  await page.reload({ waitUntil: "networkidle" });
  await expect(
    page.getByText("Consulta de teste: ajustamos a rotina de treinos.", {
      exact: true,
    }),
  ).toBeVisible();
  const today = new Date().toLocaleDateString("en-CA", {
    timeZone: "America/Sao_Paulo",
  });
  const d = new Date(`${today}T12:00:00Z`);
  const weekday = d.getUTCDay() || 7;
  const monday = new Date(d.getTime() - (weekday - 1) * 86400000)
    .toISOString()
    .slice(0, 10);
  const offset = (n) =>
    new Date(Date.parse(`${monday}T12:00:00Z`) + n * 86400000)
      .toISOString()
      .slice(0, 10);
  await page
    .getByLabel("Treino de origem", { exact: true })
    .selectOption(offset(5));
  await page.getByLabel("Destino", { exact: true }).selectOption(offset(6));
  await page
    .getByLabel("Modo de remanejamento", { exact: true })
    .selectOption("move");
  await page.getByRole("button", { name: "Aplicar", exact: true }).click();
  await expect(page.getByText(/Calendário atualizado/)).toBeVisible();
  const managed = await (
    await context.request.get(`${base}/api/athletes/${profile.id}`)
  ).json();
  assert.equal(
    managed.profile.schedule.exceptions[offset(6)].modality,
    "Longão",
  );
  assert.equal(managed.profile.schedule.week["6"].modality, "Longão");
  const movedDay = page
    .locator(".mg-day")
    .filter({ has: page.getByText("Longão", { exact: true }) });
  await movedDay.locator(".mg-day-main").click();
  await page
    .getByLabel("Meta de distância em km", { exact: true })
    .fill("18.5");
  await expect(
    page.getByLabel("Meta de distância em km", { exact: true }),
  ).toHaveValue("18.5");
  await page
    .getByRole("button", { name: "Salvar treino", exact: true })
    .click();
  await expect(page.getByText(/Treino atualizado/)).toBeVisible();
  const updatedCalendar = await (
    await context.request.get(`${base}/api/athletes/${profile.id}`)
  ).json();
  assert.equal(
    updatedCalendar.profile.schedule.exceptions[offset(6)].distanceKm,
    18.5,
  );
  assert.equal(
    updatedCalendar.profile.schedule.exceptions[offset(6)].movedFrom,
    offset(5),
  );
  await page
    .getByRole("button", {
      name: "Gerar Relatório de Evolução do Aluno",
      exact: true,
    })
    .click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "Copiar texto", exact: true }).click();
  assert.ok(
    (await page.evaluate(() => navigator.clipboard.readText())).includes(
      "Aluno Piloto Atualizado",
    ),
  );
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".mg-profile-head")).not.toBeVisible();
  await expect(page.getByRole("dialog")).toBeVisible();
  const pdf = await page.pdf({
    path: join(temporary, "report.pdf"),
    format: "A4",
    printBackground: true,
  });
  assert.equal(pdf.subarray(0, 4).toString(), "%PDF");
  await page.emulateMedia({ media: "screen" });
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await page.goto(`${base}/?tab=coach`, { waitUntil: "networkidle" });
  await page
    .getByLabel("Atleta da sessão", { exact: true })
    .selectOption(profile.id);
  await page
    .getByRole("button", { name: "Criar link do atleta", exact: true })
    .click();
  const shareUrl = await page
    .getByLabel("Link privado do atleta", { exact: true })
    .inputValue();
  const accessCode = await page
    .getByLabel("Código individual do atleta", { exact: true })
    .inputValue();
  assert.equal(new URL(shareUrl).origin, base);
  assert.equal(new URL(shareUrl).pathname, "/atleta");
  const secondLinkResponse = await context.request.post(
    `${base}/api/athletes/guilherme/access-links`,
    { data: { days: 30, scopes: ["profile"] } },
  );
  assert.equal(secondLinkResponse.status(), 201);
  const secondLink = await secondLinkResponse.json();
  assert.equal(
    secondLink.url,
    shareUrl,
    "O portal usa um único endereço geral.",
  );
  assert.notEqual(
    secondLink.accessCode,
    accessCode,
    "Cada atleta recebe um código independente.",
  );
  const secondAthleteView = await (
    await context.request.get(
      `${base}/api/athlete-access/${secondLink.accessCode}`,
    )
  ).json();
  assert.equal(secondAthleteView.athlete.name, "Guilherme — Atleta Principal");
  assert.notEqual(secondAthleteView.athlete.name, "Aluno Piloto Atualizado");
  const secondAthleteContext = await browser.newContext();
  const secondAthletePage = await secondAthleteContext.newPage();
  await secondAthletePage.goto(shareUrl, { waitUntil: "networkidle" });
  await secondAthletePage
    .getByRole("button", { name: "Código temporário", exact: true })
    .click();
  await secondAthletePage
    .getByLabel("Código individual do treinador", { exact: true })
    .fill(secondLink.accessCode);
  await secondAthletePage
    .getByRole("button", { name: "Acessar meu perfil", exact: true })
    .click();
  await expect(
    secondAthletePage.getByRole("heading", { name: /Olá, Guilherme/ }),
  ).toBeVisible();
  await secondAthletePage
    .getByRole("button", { name: "Criar usuário e senha", exact: true })
    .click();
  await secondAthletePage
    .getByLabel("Usuário", { exact: true })
    .fill("guilherme.conta");
  await secondAthletePage
    .getByLabel("Senha", { exact: true })
    .fill("senha-de-conta-sintetica-2026");
  await secondAthletePage
    .getByLabel("Confirme sua senha", { exact: true })
    .fill("senha-de-conta-sintetica-2026");
  await secondAthletePage
    .getByRole("button", { name: "Ativar meu perfil", exact: true })
    .click();
  await expect(
    secondAthletePage.getByRole("button", {
      name: "Sair do perfil",
      exact: true,
    }),
  ).toBeVisible();
  await secondAthleteContext.close();
  const token = accessCode;
  const publicView = await (
    await context.request.get(`${base}/api/athlete-access/${token}`)
  ).json();
  assert.equal(publicView.athlete.name, "Aluno Piloto Atualizado");
  assert.ok(
    !JSON.stringify(publicView).match(
      /email|whatsapp|garmin_api_key_encrypted|access_token|averageHR|restingHeartRate/i,
    ),
  );
  await page.goto(shareUrl, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Criar conta", exact: true }).click();
  await page.getByLabel("Usuário", { exact: true }).fill("aluno.piloto");
  await page
    .getByLabel("Código individual do treinador", { exact: true })
    .fill("x".repeat(43));
  await page
    .getByLabel("Senha", { exact: true })
    .fill("senha-de-teste-segura-2026");
  await page
    .getByLabel("Confirme a senha", { exact: true })
    .fill("senha-de-teste-segura-2026");
  await page
    .getByRole("button", { name: "Criar minha conta", exact: true })
    .click();
  await expect(page.locator(".athlete-access-error")).toContainText(
    "Código de convite inválido",
  );
  await expect(page).toHaveURL(shareUrl);
  await page
    .getByLabel("Código individual do treinador", { exact: true })
    .fill(accessCode);
  await page
    .getByRole("button", { name: "Criar minha conta", exact: true })
    .click();
  await expect(page.getByRole("heading", { name: /Olá, Aluno/ })).toBeVisible();
  for (const tab of [
    "Meu perfil",
    "Treinos",
    "Evolução",
    "Desafios",
    "Feedback",
  ])
    await expect(
      page.getByRole("tab", { name: tab, exact: true }),
    ).toBeVisible();
  assert.equal(new URL(page.url()).pathname, "/atleta");
  assert.equal(
    await page.evaluate((code) => document.cookie.includes(code), accessCode),
    false,
    "Código de acesso deve permanecer em cookie HttpOnly",
  );
  seedDb = createClient({
    url: `file:${join(temporary, "test.db").replace(/\\/g, "/")}`,
  });
  const goalStart = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
  }).format(new Date());
  const goalEnd = new Date(Date.parse(`${goalStart}T12:00:00Z`) + 30 * 86400000)
    .toISOString()
    .slice(0, 10);
  const activityStart = `${goalStart}T12:00:00.000Z`;
  const targetedStart = `${goalStart}T14:00:00.000Z`;
  const syntheticActivity = randomUUID();
  await seedDb.execute({
    sql: "INSERT INTO activities(id,athlete_id,dedupe_key,name,sport,started_at,distance_m,elapsed_s,moving_s,average_hr,max_hr,source_provider,canonical_provider,payload_json,created_at,updated_at) VALUES(?,?,?,'Corrida demonstrativa','Run',?,5000,1800,1740,145,170,'strava','strava','{}',datetime('now'),datetime('now'))",
    args: [
      syntheticActivity,
      profile.id,
      `strava:${syntheticActivity}`,
      activityStart,
    ],
  });
  await seedDb.execute({
    sql: "INSERT INTO activity_sources(id,activity_id,provider,provider_activity_id,source_json,created_at) VALUES(?,?,'strava',?,'{}',datetime('now'))",
    args: [randomUUID(), syntheticActivity, `strava:${syntheticActivity}`],
  });
  const targetedActivity = randomUUID();
  const structuredEvidence = {
    version: 1,
    lapOrigin: "chronological",
    targetOrigin: "Garmin · referência sintética",
    targets: [
      {
        id: "warmup-target",
        label: "Aquecimento proposto",
        type: "warmup",
        lapIndex: 1,
        startOffsetS: null,
        endOffsetS: null,
        paceMinSPerKm: 550,
        paceMaxSPerKm: 650,
        repetition: null,
        source: "Fixture Garmin",
      },
      {
        id: "work-target",
        label: "Tiro proposto",
        type: "work",
        lapIndex: 2,
        startOffsetS: null,
        endOffsetS: null,
        paceMinSPerKm: 290,
        paceMaxSPerKm: 320,
        repetition: 1,
        source: "Fixture Garmin",
      },
    ],
    samples: [],
    warnings: [],
  };
  await seedDb.execute({
    sql: "INSERT INTO activities(id,athlete_id,dedupe_key,name,sport,started_at,distance_m,elapsed_s,moving_s,average_hr,max_hr,source_provider,canonical_provider,payload_json,created_at,updated_at) VALUES(?,?,?,'Treino com alvo sincronizado','running',?,2020,945,945,145,170,'garmin','garmin','{}',datetime('now'),datetime('now'))",
    args: [
      targetedActivity,
      profile.id,
      `garmin:${targetedActivity}`,
      targetedStart,
    ],
  });
  await seedDb.execute({
    sql: "INSERT INTO activity_sources(id,activity_id,provider,provider_activity_id,source_json,created_at) VALUES(?,?,'garmin',?,?,datetime('now'))",
    args: [
      randomUUID(),
      targetedActivity,
      "777000001",
      JSON.stringify({ workoutEvidence: structuredEvidence }),
    ],
  });
  for (const [activityId, provider] of [
    [syntheticActivity, "strava"],
    [targetedActivity, "garmin"],
  ]) {
    let offset = 0;
    for (const [index, distance, duration] of [
      [1, 1000, 600],
      [2, 1000, 300],
      [3, 20, 15],
      [4, 0, 30],
    ]) {
      const startedAt = new Date(
        Date.parse(
          activityId === targetedActivity ? targetedStart : activityStart,
        ) +
          offset * 1000,
      ).toISOString();
      offset += duration;
      await seedDb.execute({
        sql: "INSERT INTO activity_laps(id,activity_id,provider,lap_index,started_at,distance_m,elapsed_s,moving_s,average_hr,max_hr) VALUES(?,?,?,?,?,?,?,?,?,?)",
        args: [
          randomUUID(),
          activityId,
          provider,
          index,
          startedAt,
          distance,
          duration,
          duration,
          140 + index * 5,
          170,
        ],
      });
    }
  }
  const distanceGoal = await context.request.post(
    `${base}/api/athletes/${profile.id}/goals`,
    {
      data: {
        title: "Desafio 20 km",
        goalType: "distance",
        startDate: goalStart,
        endDate: goalEnd,
        targetDistanceKm: 20,
        targetSessionsPerWeek: 4,
        raceName: null,
        raceDate: null,
        raceDistanceKm: null,
        targetPaceSPerKm: null,
      },
    },
  );
  assert.equal(distanceGoal.status(), 201);
  const visibleActivity = (
    await (
      await context.request.get(`${base}/api/athletes/${profile.id}/activities`)
    ).json()
  ).activities[0];
  const draftResponse = await context.request.post(
    `${base}/api/athletes/${profile.id}/messages`,
    { data: { activityId: visibleActivity.id } },
  );
  assert.equal(draftResponse.status(), 201);
  const draft = await draftResponse.json();
  const approval = await context.request.patch(
    `${base}/api/athletes/${profile.id}/messages`,
    {
      data: {
        action: "approve",
        messageIds: [draft.id],
        approvedBy: "teste-navegador",
      },
    },
  );
  assert.equal(approval.status(), 200);
  const open = await context.request.patch(
    `${base}/api/athletes/${profile.id}/messages`,
    { data: { action: "open", messageId: draft.id } },
  );
  const opened = await open.json();
  assert.equal(open.status(), 200);
  assert.match(opened.url, /^https:\/\/wa\.me\//);
  const queue = await (
    await context.request.get(`${base}/api/athletes/${profile.id}/messages`)
  ).json();
  assert.equal(queue.messages.find((m) => m.id === draft.id).status, "opened");
  assert.notEqual(queue.messages.find((m) => m.id === draft.id).status, "sent");
  await page.goto(shareUrl, { waitUntil: "networkidle" });
  await page.getByRole("tab", { name: "Desafios", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Desafios em andamento", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Sair do perfil", exact: true }),
  ).toBeVisible();
  await page.getByRole("tab", { name: "Meu perfil", exact: true }).click();
  const selfProbe = await context.request.post(`${base}/api/athlete/me/race`, {
    headers: { Origin: base },
    data: {},
  });
  assert.equal(
    selfProbe.status(),
    400,
    "A sessão do atleta deve autorizar apenas a própria rota de prova.",
  );
  await expect(
    page.getByRole("heading", { name: "Conexão Garmin", exact: true }),
  ).toBeVisible();
  await page
    .getByLabel("Personal API Key", { exact: true })
    .fill("synthetic-browser-personal-api-key-never-real-1234");
  await page
    .getByRole("button", { name: "Conectar minha Garmin", exact: true })
    .click();
  await expect(
    page.getByRole("status").filter({ hasText: /Conectado \(••••1234\)/ }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Ver calendário de provas", exact: true })
    .click();
  await page.getByRole("tab", { name: "Provas", exact: true }).click();
  await page
    .getByRole("button", { name: "Adicionar prova", exact: true })
    .click();
  await page
    .getByLabel("Nome da prova", { exact: true })
    .fill("Corrida escolhida pelo atleta");
  await page.getByLabel("Data", { exact: true }).fill(goalStart);
  await page.getByLabel("Distância (km)", { exact: true }).fill("10");
  await page
    .getByLabel("Pace-alvo opcional (m:ss/km)", { exact: true })
    .fill("5:30");
  await page
    .getByLabel("Definir como prova principal", { exact: true })
    .check();
  await page.getByRole("button", { name: "Salvar prova", exact: true }).click();
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: /treinador recebeu uma notificação/ }),
  ).toBeVisible();
  await expect(
    page
      .locator(".athlete-race-info")
      .filter({ hasText: "Corrida escolhida pelo atleta" }),
  ).toBeVisible();
  await page.getByRole("tab", { name: "Conta", exact: true }).click();
  await expect(
    page.getByText("Usuário atual: aluno.piloto", { exact: true }),
  ).toBeVisible();
  await page
    .getByLabel("Senha atual", { exact: true })
    .fill("senha-de-teste-segura-2026");
  await page
    .getByLabel("Novo usuário (opcional)", { exact: true })
    .fill("aluno.piloto.novo");
  await page
    .getByLabel("Nova senha (opcional)", { exact: true })
    .fill("nova-senha-de-atleta-segura-2026");
  await page
    .getByLabel("Confirme a nova senha", { exact: true })
    .fill("nova-senha-de-atleta-segura-2026");
  await page
    .getByRole("button", { name: "Atualizar conta", exact: true })
    .click();
  await expect(
    page.getByText("Usuário atual: aluno.piloto.novo", { exact: true }),
  ).toBeVisible();
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: /outras sessões foram encerradas/ }),
  ).toBeVisible();
  await page.getByRole("tab", { name: "Desafios", exact: true }).click();
  await expect(page.getByText("Desafio 20 km", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("progressbar", { name: "Progresso da meta Desafio 20 km" }),
  ).toBeVisible();
  await expect(page.getByText(/35% da meta/)).toBeVisible();
  await page
    .getByRole("button", { name: "Recalcular após sincronização" })
    .click();
  await expect(
    page.getByText(/Dados sincronizados|Sem sincronização registrada/),
  ).toBeVisible();
  await page.getByRole("tab", { name: "Evolução", exact: true }).click();
  await expect(
    page.getByRole("img", { name: "Evolução de volume semanal e pace médio" }),
  ).toBeVisible();
  await page.getByRole("tab", { name: "Treinos", exact: true }).click();
  await page.getByRole('group',{name:'Filtrar meus treinos'}).getByRole("button", { name: "Corrida", exact: true }).click();
  await expect(
    page.getByText("Corrida demonstrativa", { exact: true }),
  ).toBeVisible();
  await page.getByRole("tab", { name: "Feedback", exact: true }).click();
  await expect(
    page.getByText(/WhatsApp aberto · envio não confirmado/),
  ).toBeVisible();
  await expect(page.getByText(/envio não confirmado/)).toBeVisible();
  await page.getByRole("tab", { name: "Conta", exact: true }).click();
  await expect(
    page.getByText("Usuário atual: aluno.piloto.novo", { exact: true }),
  ).toBeVisible();
  await page
    .getByLabel("Senha atual", { exact: true })
    .fill("nova-senha-de-atleta-segura-2026");
  await page
    .getByLabel("Novo usuário (opcional)", { exact: true })
    .fill("aluno.piloto.atualizado");
  await page
    .getByLabel("Nova senha (opcional)", { exact: true })
    .fill("senha-final-de-atleta-segura-2026");
  await page
    .getByLabel("Confirme a nova senha", { exact: true })
    .fill("senha-final-de-atleta-segura-2026");
  await page
    .getByRole("button", { name: "Atualizar conta", exact: true })
    .click();
  await expect(
    page.getByText("Usuário atual: aluno.piloto.atualizado", { exact: true }),
  ).toBeVisible();
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: /outras sessões foram encerradas/ }),
  ).toBeVisible();
  await page.getByRole("tab", { name: "Treinos", exact: true }).click();
  await page.getByRole("button", { name: /Corrida demonstrativa/ }).click();
  await expect(page.getByTestId("automatic-workout-analysis")).toBeVisible();
  await expect(
    page.getByRole("radio", { name: "Leitura por parciais" }),
  ).toHaveAttribute("aria-checked", "true");
  await expect(
    page.getByRole("heading", { name: "Aquecimento", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Restante do treino", exact: true }),
  ).toBeVisible();
  const writes = [];
  const trackWrites = (request) => {
    if (["POST", "PUT", "PATCH", "DELETE"].includes(request.method()))
      writes.push(request.url());
  };
  page.on("request", trackWrites);
  await page.getByLabel("Aquecimento até", { exact: true }).selectOption("0");
  await page
    .getByRole("button", { name: "Checar faixa", exact: true })
    .first()
    .click();
  await page.getByLabel("Ritmo mínimo", { exact: true }).fill("9:50");
  await page.getByLabel("Ritmo máximo", { exact: true }).fill("10:10");
  await page
    .getByRole("button", { name: "Aplicar faixa", exact: true })
    .click();
  await expect(
    page.getByRole("status").filter({ hasText: /Dentro/ }),
  ).toBeVisible();
  await page.getByLabel("Ritmo mínimo", { exact: true }).fill("0:00");
  await page
    .getByRole("button", { name: "Aplicar faixa", exact: true })
    .click();
  assert.deepEqual(
    writes,
    [],
    "Corte e faixa rápida não devem gravar dados nem consultar a integração",
  );
  page.off("request", trackWrites);
  await page.getByRole("button", { name: /Corrida demonstrativa/ }).click();
  await page
    .getByRole("button", { name: /Treino com alvo sincronizado/ })
    .click();
  await expect(
    page.getByRole("radio", { name: "Alvos sincronizados" }),
  ).toHaveAttribute("aria-checked", "true");
  await expect(page.getByText("Tiro proposto", { exact: true })).toBeVisible();
  await expect(page.locator(".awa-target").first()).toContainText("10:00");
  await expect(page.locator(".awa-target").first()).toContainText("Lap 1");
  await expect(
    page.getByRole("img", {
      name: "Ritmo durante o treino e faixa-alvo sincronizada",
    }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Sair do perfil", exact: true })
    .click();
  await expect(page.getByLabel("Usuário", { exact: true })).toBeVisible();
  await page.setViewportSize({ width: 375, height: 812 });
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    ),
    false,
    "Análise do atleta sem overflow no celular",
  );
  await page.goto(`${base}/?tab=coach`, { waitUntil: "networkidle" });
  await expect(
    page.getByRole("heading", { name: /Notificações do atleta/ }),
  ).toBeVisible();
  await expect(
    page.getByText("Nova prova informada: Corrida escolhida pelo atleta", {
      exact: true,
    }),
  ).toBeVisible();
  await page
    .getByLabel("Atleta da sessão", { exact: true })
    .selectOption(profile.id);
  await page
    .getByLabel("Atividade para análise pós-treino", { exact: true })
    .selectOption(syntheticActivity);
  await expect(page.getByTestId("automatic-workout-analysis")).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Restante do treino", exact: true }),
  ).toBeVisible();
  seedDb.close();
  await page.setViewportSize({ width: 375, height: 812 });
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    ),
    false,
    "Ficha sem overflow no celular",
  );
  await page.goto(`${base}/?tab=coach`, { waitUntil: "networkidle" });
  await page
    .getByLabel("Atleta das metas", { exact: true })
    .selectOption(profile.id);
  await expect(page.getByText("Desafio 20 km", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Criar meta", exact: true }).click();
  await page.getByLabel("Nome", { exact: true }).fill("Frequência de teste");
  await page
    .locator(".goal-form-grid select")
    .first()
    .selectOption("frequency");
  const managerStart = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
  }).format(new Date());
  const managerEnd = new Date(
    Date.parse(`${managerStart}T12:00:00Z`) + 21 * 86400000,
  )
    .toISOString()
    .slice(0, 10);
  await page.getByLabel("Início", { exact: true }).fill(managerStart);
  await page.getByLabel("Final do período", { exact: true }).fill(managerEnd);
  await page.getByLabel("Treinos de corrida por semana").fill("4");
  await page
    .getByRole("button", { name: "Criar desafio", exact: true })
    .click();
  await expect(
    page.getByText("Frequência de teste", { exact: true }),
  ).toBeVisible();
  await expect(page.locator(".goal-status")).toHaveCount(2);
  const savedGoals = await (
    await context.request.get(`${base}/api/athletes/${profile.id}/goals`)
  ).json();
  assert.ok(
    savedGoals.goals.some(
      (g) =>
        g.goal.title === "Frequência de teste" &&
        g.goal.targetSessionsPerWeek === 4,
    ),
  );
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    ),
    false,
    "Gestao sem overflow no celular",
  );
  assert.deepEqual(pageErrors, []);
  console.log(
    "E2E de gestao aprovado em banco isolado: cadastro, chave mascarada, edicao, agenda, remanejamento, diario, relatorio e celular.",
  );
} finally {
  await browser?.close();
  seedDb?.close();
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
