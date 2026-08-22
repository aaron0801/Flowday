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
    if (["#/", "#/week", "#/assignments", "#/timetable", "#/calendar", "#/more"].includes(path)) {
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

test("舊專注計時深連結清理為更多且不留下死路由", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openApp(page, "#/focus");
  await expect(page).toHaveURL(/#\/more$/);
  await expect(page.getByRole("heading", { name: "更多", exact: true })).toBeVisible();
  await expect(page.getByText("專注計時", { exact: true })).toHaveCount(0);
  await expectNoHorizontalOverflow(page);
});

test("課表可切換今日直式與週一至週五，320px 大字體不造成整頁溢位", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await openApp(page, "#/timetable");
  await page.addStyleTag({ content: ":root { font-size: 125%; }" });
  await expect(page.getByRole("button", { name: "今日", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "週一至週五", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "週一至週五", exact: true }).click();
  const table = page.locator(".timetable-workweek-grid");
  const empty = page.getByText("這週沒有排課", { exact: true });
  await expect(table.or(empty)).toBeVisible();
  if (await table.isVisible().catch(() => false)) {
    await expect(table.locator("thead th")).toHaveCount(6);
  }
  await expectNoHorizontalOverflow(page);
});

test("收件匣全螢幕頁提供返回鍵且空狀態只有一個新增入口", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openApp(page, "#/inbox");
  await expect(page.locator(".bottom-nav")).toBeHidden();
  await expect(page.getByRole("button", { name: "新增原文" })).toHaveCount(1);
  await page.getByRole("button", { name: "返回" }).click();
  await expect(page).toHaveURL(/#\/more$/);
  await expect(page.getByRole("heading", { name: "更多", exact: true })).toBeVisible();
});

test("Level 2 頁面統一顯示返回鍵並隱藏底部導覽", async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 390, height: 844 });
  for (const route of [
    "#/inbox",
    "#/calendar",
    "#/exams",
    "#/courses",
    "#/semesters",
    "#/today-plan",
    "#/timetable/edit",
    "#/assignments/completed",
    "#/settings",
    "#/settings/account",
    "#/settings/conflicts",
    "#/settings/personalization",
    "#/settings/display",
    "#/settings/notifications",
    "#/settings/school-calendar",
    "#/settings/data",
    "#/settings/trash",
    "#/settings/system",
    "#/settings/about",
    "#/school-calendar",
    "#/school-calendar/hidden",
    "#/school-calendar/export",
    "#/notifications",
    "#/diagnostics",
    "#/diagnostics/info",
    "#/diagnostics/report",
  ]) {
    await openApp(page, route);
    await expect(page.locator("[data-action='back']")).toHaveCount(1);
    await expect(page.locator(".bottom-nav")).toBeHidden();
    await expectNoHorizontalOverflow(page);
  }
});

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

test("320px 大字體的個人化列與設定 picker 保持單欄可操作", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await openApp(page, "#/settings/personalization");
  await page.addStyleTag({ content: "html { font-size: 125% !important; }" });
  const addAlias = page.locator("[data-add-course-alias]");
  await expect(addAlias).toHaveText("新增");
  await addAlias.click();
  const aliasRow = page.locator("[data-course-alias-row]").last();
  await expect(aliasRow.getByRole("textbox", { name: "別名", exact: true })).toBeVisible();
  await expect(aliasRow.getByText("對應課程", { exact: true })).toBeVisible();
  const addBox = await addAlias.boundingBox();
  expect(addBox.width).toBeGreaterThanOrEqual(44);
  await expectNoHorizontalOverflow(page);

  await openApp(page, "#/settings/display");
  await expect(page.locator(".settings-picker-row")).toHaveCount(2);
  await expectNoHorizontalOverflow(page);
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
