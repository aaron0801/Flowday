import { expect, test } from "@playwright/test";

async function enterDemo(page, route = "#/") {
  await page.goto(`/${route}`);
  await page.waitForLoadState("domcontentloaded");
  await page.waitForFunction(() => document.querySelector("#app")?.childElementCount > 0);
  const legacyEmpty = page.getByRole("button", { name: "建立空白帳號" });
  if (await legacyEmpty.isVisible().catch(() => false)) {
    await legacyEmpty.click();
    await expect(page.getByRole("button", { name: "進入 Flowday" })).toBeVisible();
  }
  const firstUse = page.getByRole("button", { name: "進入 Flowday" });
  if (await firstUse.isVisible().catch(() => false)) {
    await page.getByRole("radio", { name: /載入示範資料/ }).check();
    await firstUse.click();
    await expect(page.locator(".bottom-nav")).toBeVisible();
  }
  if (!page.url().includes(route)) await page.goto(`/${route}`);
  await expect(page.locator("#app")).not.toBeEmpty();
}

async function expectNoPageOverflow(page) {
  const result = await page.evaluate(() => ({
    html: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    body: document.body.scrollWidth - document.body.clientWidth,
  }));
  expect(result.html).toBeLessThanOrEqual(1);
  expect(result.body).toBeLessThanOrEqual(1);
}

test.beforeEach(async ({ page }) => {
  page.rcConsoleProblems = [];
  page.on("console", (message) => {
    if (["error", "warning"].includes(message.type())) page.rcConsoleProblems.push(message.text());
  });
  page.on("pageerror", (error) => page.rcConsoleProblems.push(error.message));
});

test.afterEach(async ({ page }) => {
  expect(page.rcConsoleProblems).toEqual([]);
});

test("完成帳號重整十次不重跑 Migration、Onboarding 或假更新", async ({ page }) => {
  test.setTimeout(90_000);
  await enterDemo(page, "#/");
  const completion = await page.evaluate(async () => {
    const { flowdayRuntime } = await import("./js/platform/runtime.js");
    const runtime = flowdayRuntime();
    return {
      local: await runtime.local.getMetadata("onboardingComplete"),
      legacy: await runtime.local.getMetadata("legacyDecision"),
      cloud: runtime.repository.list("user_preferences")
        .some((record) => record.values?.onboardingComplete === true),
    };
  });
  expect(completion.local?.completedAt).toBeTruthy();
  expect(completion.legacy?.sourceVersion).toBe("flowday-v0.2.1");
  expect(completion.cloud).toBe(true);
  await page.waitForLoadState("networkidle");
  for (let index = 0; index < 10; index += 1) {
    await page.reload();
    await page.waitForFunction(() => document.querySelector("#app")?.childElementCount > 0);
    await expect(page.locator(".bottom-nav")).toBeVisible();
    await expect(page.getByRole("button", { name: "建立空白帳號" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "進入 Flowday" })).toHaveCount(0);
    await expect(page.getByText("Flowday 有新版本", { exact: true })).toHaveCount(0);
    await page.waitForLoadState("networkidle");
  }
});

test("RC 主要按鈕矩陣會實際改變 route、state 或 overlay", async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await enterDemo(page, "#/timetable");

  await page.getByRole("button", { name: "週一至週五", exact: true }).click();
  await expect(page.locator(".timetable-workweek-grid")).toBeVisible();
  await expect(page.locator(".timetable-workweek-grid thead th")).toHaveCount(6);
  const gridGeometry = await page.locator(".timetable-workweek-scroll").evaluate((element) => ({
    clientWidth: element.clientWidth,
    scrollWidth: element.scrollWidth,
  }));
  expect(gridGeometry.scrollWidth).toBeLessThanOrEqual(gridGeometry.clientWidth + 1);

  await page.getByRole("link", { name: "所有課程", exact: true }).click();
  await expect(page).toHaveURL(/#\/courses$/);
  await page.getByRole("button", { name: "返回" }).click();
  await expect(page).toHaveURL(/#\/timetable$/);

  await page.getByRole("link", { name: "編輯課表" }).click();
  await expect(page).toHaveURL(/#\/timetable\/edit$/);
  await page.getByRole("button", { name: "返回" }).click();
  await expect(page).toHaveURL(/#\/timetable$/);

  await page.goto("/#/week");
  const periodBefore = await page.locator(".agenda-period-navigation strong").textContent();
  await page.getByRole("button", { name: /查看下一/ }).click();
  await expect(page.locator(".agenda-period-navigation strong")).not.toHaveText(periodBefore ?? "");
  await page.locator(".week-more-filters > summary").click();
  await expect(page.locator(".week-filter-popover")).toBeVisible();

  await page.goto("/#/assignments");
  await page.getByRole("button", { name: "新增內容" }).click();
  const addMenu = page.getByRole("dialog");
  await expect(addMenu).toBeVisible();
  await addMenu.getByRole("button", { name: "關閉" }).click();
  await expect(addMenu).toBeHidden();

  await page.goto("/#/more");
  await page.getByRole("link", { name: /收件匣/ }).click();
  await expect(page).toHaveURL(/#\/inbox$/);
  await page.getByRole("button", { name: "返回" }).click();
  await expect(page).toHaveURL(/#\/more$/);

  await page.goto("/#/settings/system");
  await page.getByRole("button", { name: /快速健康檢查/ }).click();
  await expect(page.getByText(/快速健康檢查已完成/)).toBeVisible();
  await expectNoPageOverflow(page);
});

test("320 至 430px 主要 RC 頁面截圖與溢位驗證", async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  const routes = [
    ["home", "#/"],
    ["week", "#/week"],
    ["tasks", "#/assignments"],
    ["timetable-today", "#/timetable"],
    ["courses", "#/courses"],
    ["calendar", "#/calendar"],
    ["settings", "#/settings"],
    ["personalization", "#/settings/personalization"],
    ["diagnostics", "#/diagnostics"],
  ];
  for (const width of [320, 375, 390, 393, 430]) {
    await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
    for (const [name, route] of routes) {
      await enterDemo(page, route);
      await expectNoPageOverflow(page);
      await page.screenshot({ path: testInfo.outputPath(`${name}-${width}.png`), fullPage: true });
    }
    await enterDemo(page, "#/courses");
    await page.locator("[data-course-id]").first().click();
    await expect(page).toHaveURL(/#\/courses\/[^/]+$/);
    await expectNoPageOverflow(page);
    await page.screenshot({ path: testInfo.outputPath(`course-detail-${width}.png`), fullPage: true });
    await page.getByRole("button", { name: "課表與臨時異動" }).click();
    await expect(page).toHaveURL(/#\/courses\/[^/]+\/schedule$/);
    await expectNoPageOverflow(page);
    await page.screenshot({ path: testInfo.outputPath(`temporary-change-${width}.png`), fullPage: true });
    await page.goto("/#/timetable");
    await page.getByRole("button", { name: "週一至週五", exact: true }).click();
    await expectNoPageOverflow(page);
    const geometry = await page.locator(".timetable-workweek-scroll").evaluate((element) => ({
      clientWidth: element.clientWidth,
      scrollWidth: element.scrollWidth,
    }));
    expect(geometry.scrollWidth).toBeLessThanOrEqual(geometry.clientWidth + 1);
    await page.screenshot({ path: testInfo.outputPath(`timetable-week-${width}.png`), fullPage: true });
  }

  await page.setViewportSize({ width: 844, height: 390 });
  await enterDemo(page, "#/timetable");
  await page.getByRole("button", { name: "週一至週五", exact: true }).click();
  await expectNoPageOverflow(page);
  await page.screenshot({ path: testInfo.outputPath("timetable-week-landscape.png"), fullPage: true });
});

test("關鍵新增、儲存、返回與課表流程重新執行三十輪", async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await enterDemo(page, "#/assignments");
  for (let index = 1; index <= 30; index += 1) {
    const title = `RC 重複驗證 ${index}`;
    await page.getByRole("button", { name: "新增內容" }).click();
    await page.getByRole("button", { name: /手動新增作業/ }).click();
    await page.getByLabel("作業名稱").fill(title);
    await page.getByRole("button", { name: "新增作業" }).click();
    await expect(page.getByText(title, { exact: true })).toHaveCount(1);
    await page.goto("/#/timetable");
    await page.getByRole("button", { name: "週一至週五", exact: true }).click();
    await page.getByRole("link", { name: "所有課程", exact: true }).click();
    await page.getByRole("button", { name: "返回" }).click();
    await page.goto("/#/assignments");
    await expect(page.getByText(title, { exact: true })).toHaveCount(1);
  }
  await expect(page.locator("[data-assignment-id]").filter({ hasText: "RC 重複驗證" })).toHaveCount(30);
});
