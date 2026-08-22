import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  page.flowdayConsoleProblems = [];
  page.on("console", (message) => {
    if (["error", "warning"].includes(message.type())) {
      page.flowdayConsoleProblems.push(message.text());
    }
  });
  page.on("pageerror", (error) => page.flowdayConsoleProblems.push(error.message));
});

test.afterEach(async ({ page }) => {
  expect(page.flowdayConsoleProblems).toEqual([]);
});

async function enterDemo(page, route = "#/") {
  await page.goto(`/${route}`);
  await page.waitForLoadState("domcontentloaded");
  await page.waitForFunction(() => document.querySelector("#app")?.childElementCount > 0);
  const legacyEmpty = page.getByRole("button", { name: "建立空白帳號" });
  if (await legacyEmpty.isVisible().catch(() => false)) await legacyEmpty.click();
  const firstUse = page.getByRole("button", { name: "進入 Flowday" });
  if (await firstUse.isVisible().catch(() => false)) {
    await page.getByRole("radio", { name: /載入示範資料/ }).check();
    await firstUse.click();
  }
  await expect(page.locator("#app")).not.toBeEmpty();
}

async function expectNoHorizontalOverflow(page) {
  const overflow = await page.evaluate(() => ({
    document: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    body: document.body.scrollWidth - document.body.clientWidth,
  }));
  expect(overflow.document).toBeLessThanOrEqual(1);
  expect(overflow.body).toBeLessThanOrEqual(1);
}

test("375px 快速切換中心可直接到本週且最近使用去重", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await enterDemo(page);
  await page.getByRole("button", { name: /搜尋或快速切換/ }).click();
  const dialog = page.getByRole("dialog", { name: "搜尋 Flowday" });
  await expect(dialog.getByRole("heading", { name: "常用功能" })).toBeVisible();
  await expect(dialog.getByRole("heading", { name: "時間範圍" })).toBeVisible();
  await expect(dialog.getByRole("heading", { name: "主要頁面" })).toHaveCount(0);
  await expect(dialog.getByRole("heading", { name: "快速操作" })).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: /快速新增/ })).toBeVisible();
  await dialog.locator('[data-command-shortcut="this-week"]').click();
  await expect(page).toHaveURL(/#\/week$/);
  await expect(page.getByRole("heading", { name: "本週", exact: true })).toBeVisible();
  await expect(page.locator(".bottom-nav [aria-current='page']")).toHaveAttribute("data-route", "week");
  await expectNoHorizontalOverflow(page);

  await page.getByRole("link", { name: "首頁" }).click();
  await expect(page).toHaveURL(/#\/$/);
  await page.getByRole("button", { name: /搜尋或快速切換/ }).click();
  const recent = page.getByRole("region", { name: "最近使用" });
  await expect(recent.locator('[data-command-shortcut="this-week"]')).toHaveCount(1);
});

test("320px 大字體的首頁快速操作與 Command Center 不水平溢位", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await enterDemo(page);
  await page.addStyleTag({ content: "html { font-size: 125% !important; }" });
  await expect(page.getByRole("navigation", { name: "首頁快速操作" })).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await page.getByRole("button", { name: /搜尋或快速切換/ }).click();
  await expect(page.locator(".command-shortcut-grid").first()).toHaveCSS("grid-template-columns", /.+/);
  await expectNoHorizontalOverflow(page);
});
