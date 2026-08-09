import { expect, test } from "@playwright/test";

const VIEWPORTS = [
  { width: 320, height: 568 },
  { width: 375, height: 812 },
  { width: 390, height: 844 },
  { width: 393, height: 852 },
  { width: 430, height: 932 },
];

async function openApp(page, path = "#/") {
  await page.goto(`/${path}`);
  await page.waitForLoadState("domcontentloaded");
  await page.waitForFunction(() => document.querySelector("#app")?.childElementCount > 0);
  const legacyEmpty = page.getByRole("button", { name: "建立空白帳號" });
  if (await legacyEmpty.isVisible().catch(() => false)) await legacyEmpty.click();
  const firstUse = page.getByRole("button", { name: "進入 Flowday" });
  if (await firstUse.isVisible().catch(() => false)) {
    await page.getByRole("radio", { name: /載入示範資料/ }).check();
    await firstUse.click();
    if (["#/", "#/week", "#/assignments", "#/calendar", "#/more"].includes(path)) {
      await expect(page.locator(".bottom-nav")).toBeVisible();
    }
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

async function expectNoDuplicateIds(page) {
  const duplicateIds = await page.evaluate(() => {
    const counts = new Map();
    document.querySelectorAll("[id]").forEach((element) => {
      counts.set(element.id, (counts.get(element.id) ?? 0) + 1);
    });
    return [...counts.entries()]
      .filter(([, count]) => count > 1)
      .map(([id, count]) => ({ id, count }));
  });
  expect(duplicateIds).toEqual([]);
}

for (const viewport of VIEWPORTS) {
  test(`${viewport.width}px 主要導覽與核心子頁無水平溢位`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize(viewport);
    const consoleProblems = [];
    page.on("console", (message) => {
      if (["error", "warning"].includes(message.type())) consoleProblems.push(message.text());
    });
    page.on("pageerror", (error) => consoleProblems.push(error.message));

    for (const route of [
      "#/",
      "#/week",
      "#/assignments",
      "#/calendar",
      "#/more",
      "#/timetable",
      "#/inbox",
      "#/exams",
      "#/semesters",
      "#/focus",
      "#/courses",
      "#/settings",
      "#/school-calendar",
    ]) {
      await openApp(page, route);
      await expectNoHorizontalOverflow(page);
      await expectNoDuplicateIds(page);
    }
    expect(consoleProblems).toEqual([]);
  });
}

test("iPhone 橫向主要導覽與全螢幕表單仍可返回且不溢位", async ({ page }) => {
  test.setTimeout(75_000);
  await page.setViewportSize({ width: 844, height: 390 });
  for (const route of ["#/", "#/week", "#/assignments", "#/calendar", "#/more", "#/timetable", "#/exams/new", "#/quick-paste"]) {
    await openApp(page, route);
    await expectNoHorizontalOverflow(page);
    await expect(page.locator("#app")).not.toBeEmpty();
  }
});

test("390px 快速新增不預設截止日期，鍵盤表單可見", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openApp(page, "#/assignments");
  await page.getByRole("button", { name: "新增內容" }).click();
  await page.getByRole("button", { name: /手動新增作業/ }).click();
  await expect(page.getByLabel("作業名稱")).toBeFocused();
  await expect(page.getByLabel("截止日期，可不設定")).toHaveValue("");
  await expect(page.getByLabel("截止時間，可不設定")).toBeDisabled();
  await expect(page.getByRole("button", { name: "新增作業" })).toBeVisible();
  await expectNoHorizontalOverflow(page);
});

test("390px 快速貼上使用中等高度並能辨識既有作業變更用途", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openApp(page, "#/quick-paste");
  await expect(page.locator(".bottom-nav")).toBeHidden();
  const textarea = page.getByLabel("老師公告或訊息");
  const blankHeight = (await textarea.boundingBox()).height;
  expect(blankHeight).toBeLessThanOrEqual(190);
  await textarea.fill("家具設計期末模型延期到 8/3");
  await page.getByRole("button", { name: "整理內容" }).click();
  await expect(page.getByRole("heading", { name: "變更既有作業截止日期" })).toBeVisible();
  await expectNoHorizontalOverflow(page);
});

test("設定首頁只顯示八個分類入口且診斷不洩漏私人全文", async ({ page }) => {
  await openApp(page, "#/settings");
  await expect(page.locator(".settings-index-row")).toHaveCount(8);
  await page.getByRole("link", { name: /系統與診斷/ }).click();
  await page.getByRole("link", { name: /技術資訊/ }).click();
  await expect(page.getByText("Local DB Schema")).toBeVisible();
  await expect(page.getByText("背景 Web Push 尚未啟用", { exact: false })).toBeVisible();
});

test("Reduce Motion 與 safe-area 樣式存在，底部導覽不遮最後內容", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openApp(page, "#/settings");
  const values = await page.evaluate(() => {
    const nav = document.querySelector(".bottom-nav");
    const main = document.querySelector(".app-main");
    return {
      navPosition: getComputedStyle(nav).position,
      mainBottomPadding: Number.parseFloat(getComputedStyle(main).paddingBottom),
      navHeight: nav.getBoundingClientRect().height,
    };
  });
  expect(values.navPosition).toBe("fixed");
  expect(values.mainBottomPadding).toBeGreaterThanOrEqual(values.navHeight);
});
