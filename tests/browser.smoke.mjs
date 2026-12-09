import assert from "node:assert/strict";
import { chromium, expect } from "@playwright/test";

const base = process.env.TEST_BASE_URL || "http://localhost:8890";
const browser = await chromium.launch();
try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    timezoneId: "America/Sao_Paulo",
    permissions: ["clipboard-read", "clipboard-write"],
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const response = await page.goto(base, { waitUntil: "networkidle" });
  assert.equal(response.status(), 200);
  await expect(
    page.getByRole("heading", { name: /Olá, Guilherme/ }),
  ).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute(
    "data-theme",
    /^(light|dark)$/,
  );
  await page.getByRole("button", { name: "Ativar tema escuro" }).click();
  assert.equal(
    await page.evaluate(() => document.documentElement.dataset.theme),
    "dark",
  );
  await page.reload({ waitUntil: "networkidle" });
  await expect(
    page.getByRole("button", { name: "Ativar tema claro" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Ativar tema claro" }).click();
  const api = await context.request.get(`${base}/api/dashboard`);
  assert.equal(api.status(), 200);
  const data = await api.json();
  assert.equal(data.athletes.length, 4);
  assert.equal(data.athletes.filter((a) => a.demo).length, 3);
  const realAthlete = data.athletes.find((a) => !a.demo);
  const simulatedAthlete = data.athletes.find((a) => a.demo);
  const athleteSelect = page.getByLabel("Selecionar atleta", { exact: true });
  await athleteSelect.selectOption(simulatedAthlete.id);
  await expect(
    page.getByRole("heading", {
      name: new RegExp(`Olá, ${simulatedAthlete.name.split(" ")[0]}`),
    }),
  ).toBeVisible();
  await athleteSelect.selectOption(realAthlete.id);
  await expect(
    page.getByRole("heading", { name: /Olá, Guilherme/ }),
  ).toBeVisible();
  assert.ok(
    !JSON.stringify(data).includes("GCDC_"),
    "A resposta nao deve conter a chave Garmin",
  );
  if (realAthlete.activities.some((a) => /run|trail/i.test(a.type))) {
    await page.getByRole("button", { name: "Corrida", exact: true }).click();
    await page.locator(".activity-row").first().click();
    await expect(page.locator(".activity-detail").first()).toBeVisible();
    const activity = [...realAthlete.activities]
      .filter((a) => /run|trail/i.test(a.type))
      .sort((a, b) => b.start.localeCompare(a.start))[0];
    if (activity.distance > 0) {
      const distance = page.locator(".activity-distance").first();
      await expect(distance).toContainText(
        (activity.distance / 1000).toLocaleString("pt-BR", {
          maximumFractionDigits: 1,
          minimumFractionDigits: 1,
        }),
      );
    }
    if (activity.zones.some((zone) => zone !== null))
      await expect(page.locator(".zones-detail").first()).toBeVisible();
  }
  await page.getByRole("button", { name: "Treinador", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Treinos programados e pós-treino" }),
  ).toBeVisible({ timeout: 15000 });
  const postWorkoutSelect = page.getByLabel(
    "Atividade para análise pós-treino",
    { exact: true },
  );
  const activityPage = await (
    await context.request.get(
      `${base}/api/athletes/${realAthlete.id}/activities`,
    )
  ).json();
  await expect(postWorkoutSelect.locator("option")).toHaveCount(
    activityPage.activities.length + 1,
  );
  await postWorkoutSelect.selectOption({ index: 1 });
  await expect(page.locator(".coach-postworkout-stats article")).toHaveCount(9);
  for (const athlete of data.athletes)
    await expect(
      page.getByRole("link", { name: athlete.name, exact: true }).first(),
    ).toBeVisible();
  await page
    .getByRole("button", { name: /Feedback semanal|Gerar feedback/i })
    .first()
    .click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: /Copiar feedback/ }).click();
  await expect(page.getByRole("button", { name: /Copiado/ })).toBeVisible();
  assert.ok(
    (await page.evaluate(() => navigator.clipboard.readText())).includes(
      "Guilherme",
    ),
  );
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await page.getByRole("button", { name: "Perspectivas", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Perspectivas", exact: true }),
  ).toBeVisible();
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    ),
    false,
    "Desktop nao deve ter overflow horizontal",
  );
  await page.setViewportSize({ width: 375, height: 812 });
  await page.getByRole("button", { name: "Abrir menu" }).click();
  await page.getByRole("button", { name: "Meu perfil", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: /Olá, Guilherme/ }),
  ).toBeVisible();
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    ),
    false,
    "Celular nao deve ter overflow horizontal",
  );
  const csrf = await context.request.post(`${base}/api/sync`, {
    headers: { Origin: "https://example.com" },
  });
  assert.equal(csrf.status(), 403);
  assert.deepEqual(errors, [], "Pagina sem erros JavaScript");
  console.log(
    "E2E aprovado: dashboard, dados isolados, unidades, treinador, feedback, projecoes, celular e bloqueio CSRF.",
  );
  await context.close();
} finally {
  await browser.close();
}
