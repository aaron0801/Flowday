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
  if (await legacyEmpty.isVisible().catch(() => false)) {
    await legacyEmpty.click();
    await expect(page.getByRole("button", { name: "進入 Flowday" })).toBeVisible();
  }
  const firstUse = page.getByRole("button", { name: "進入 Flowday" });
  if (await firstUse.isVisible().catch(() => false)) {
    await page.getByRole("radio", { name: /載入示範資料/ }).check();
    await firstUse.click();
    await expect(firstUse).toBeHidden();
  }
  await expect(page.locator("#app")).not.toBeEmpty();
}

async function noOverflow(page) {
  const diagnostics = await page.evaluate(() => ({
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    offenders: [...document.querySelectorAll("*")]
      .map((element) => {
        const rect = element.getBoundingClientRect();
        return {
          selector: [
            element.tagName.toLowerCase(),
            element.id ? `#${element.id}` : "",
            ...[...element.classList].map((name) => `.${name}`),
          ].join(""),
          left: Math.round(rect.left),
          right: Math.round(rect.right),
          scrollWidth: element.scrollWidth,
          clientWidth: element.clientWidth,
        };
      })
      .filter((item) =>
        item.left < -1
        || item.right > document.documentElement.clientWidth + 1
        || item.scrollWidth > item.clientWidth + 1)
      .slice(0, 12),
  }));
  expect(
    diagnostics.overflow,
    `水平溢位元素：${JSON.stringify(diagnostics.offenders)}`,
  ).toBeLessThanOrEqual(1);
}

async function onboardingFieldFits(page) {
  const geometry = await page.locator(".onboarding-name").evaluate((field) => {
    const input = field.querySelector("input");
    const fieldRect = field.getBoundingClientRect();
    const inputRect = input.getBoundingClientRect();
    const styles = getComputedStyle(field);
    return {
      documentWidth: document.documentElement.scrollWidth,
      viewportWidth: document.documentElement.clientWidth,
      fieldLeft: fieldRect.left,
      fieldRight: fieldRect.right,
      inputLeft: inputRect.left,
      inputRight: inputRect.right,
      contentLeft: fieldRect.left + Number.parseFloat(styles.paddingLeft),
      contentRight: fieldRect.right - Number.parseFloat(styles.paddingRight),
    };
  });
  expect(geometry.documentWidth).toBeLessThanOrEqual(geometry.viewportWidth);
  expect(geometry.inputLeft).toBeGreaterThanOrEqual(geometry.contentLeft - 1);
  expect(geometry.inputRight).toBeLessThanOrEqual(geometry.contentRight + 1);
}

test("作業列表與格狀模式保留排序並可進入詳情", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await enterDemo(page, "#/assignments");
  await expect(page.getByRole("heading", { name: "作業", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "目前排序：最快到期" })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("assignments-list.png"), fullPage: true });
  await page.getByRole("button", { name: "切換為緊湊顯示" }).click();
  await expect(page.locator(".assignment-grid.view-compact")).toBeVisible();
  await expect(page.getByRole("button", { name: "目前排序：最快到期" })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("assignments-grid.png"), fullPage: true });
  await page.locator("[data-assignment-id]").first().click();
  await expect(page.getByRole("heading", { name: "製作進度" })).toBeVisible();
  await noOverflow(page);
});

test("課程列表與格狀模式、設定八分類及通知勿擾可操作", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await enterDemo(page, "#/courses");
  await expect(page.locator(".course-grid.view-detailed")).toBeVisible();
  await page.getByRole("button", { name: "切換為緊湊顯示" }).click();
  await expect(page.locator(".course-grid.view-compact")).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("courses-grid.png"), fullPage: true });
  await page.goto("/#/settings");
  await expect(page.locator(".settings-index-row")).toHaveCount(8);
  await page.screenshot({ path: testInfo.outputPath("settings-home.png"), fullPage: true });
  await page.getByRole("link", { name: /通知與提醒/ }).click();
  await expect(page.getByRole("heading", { name: "勿擾時間" })).toBeVisible();
  await page.getByLabel("開始").fill("21:30");
  await page.getByLabel("結束").fill("07:30");
  await page.getByRole("button", { name: "儲存勿擾時間" }).click();
  await expect(page.getByText("勿擾時間已儲存")).toBeVisible();
  await noOverflow(page);
});

test("快速新增鍵盤、快速貼上與確認頁 Footer 不遮內容", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await enterDemo(page, "#/assignments");
  await page.getByRole("button", { name: "新增內容" }).click();
  await page.getByRole("button", { name: /手動新增作業/ }).click();
  await expect(page.getByRole("dialog", { name: "快速新增作業" })).toHaveCSS("opacity", "1");
  await page.getByLabel("作業名稱").fill("iPhone 鍵盤測試");
  await expect(page.getByRole("button", { name: "新增作業" })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("quick-add.png") });
  const quickAddDialog = page.getByRole("dialog", { name: "快速新增作業" });
  await quickAddDialog.getByRole("button", { name: "取消" }).click();
  await page.getByRole("button", { name: "放棄變更" }).click();
  await expect(quickAddDialog).toBeHidden();
  await page.goto("/#/quick-paste");
  await page.getByLabel("老師公告或訊息").fill("英文課飲料分類簡報延期到 8/3，補充練習口說，不用重傳 PDF。");
  await page.getByRole("button", { name: "整理內容" }).click();
  await expect(page.getByRole("heading", { name: "變更既有作業截止日期" })).toBeVisible();
  await page.getByRole("button", { name: /確認與修正|更新截止日期前確認|繼續確認/ }).click();
  await expect(page.locator(".quick-paste-footer")).toBeVisible();
  const lastReviewSection = page.locator(".parsed-assignment-review").locator(":scope > *").last();
  await lastReviewSection.scrollIntoViewIfNeeded();
  const overlap = await page.evaluate(() => {
    const footer = document.querySelector(".quick-paste-footer");
    const last = document.querySelector(".parsed-assignment-review")?.lastElementChild;
    if (!footer || !last) return 0;
    return Math.max(0, last.getBoundingClientRect().bottom - footer.getBoundingClientRect().top);
  });
  expect(overlap).toBeLessThanOrEqual(0);
  await page.screenshot({ path: testInfo.outputPath("quick-paste-review.png"), fullPage: true });
});

test("校務列表、月曆、詳情、隱藏管理與 ICS 預覽可操作", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 393, height: 852 });
  await enterDemo(page, "#/school-calendar");
  await expect(page.getByText(/目前顯示 \d+／全學年 \d+/)).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("school-list.png"), fullPage: true });
  await page.getByRole("radio", { name: "月曆", exact: true }).check();
  await expect(page.locator(".school-month-grid")).toBeVisible();
  await expect(page.getByText("圖例")).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("school-month.png"), fullPage: true });
  await page.getByRole("radio", { name: "列表", exact: true }).check();
  await page.locator("[data-school-event-id]").first().click();
  await expect(page.getByRole("button", { name: /加入 Apple 行事曆/ })).toBeVisible();
  await expect(page.getByText(/南臺科技大學 115 學年度行事曆/)).toBeVisible();
  await page.getByRole("dialog", { name: "校務事件" }).getByRole("button", { name: "關閉" }).click();
  await page.goto("/#/school-calendar/export");
  await expect(page.getByText("匯出預覽")).toBeVisible();
  await expect(page.getByText(/事件數量/)).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("school-export.png"), fullPage: true });
  await page.goto("/#/school-calendar/hidden");
  await expect(page.getByRole("heading", { name: "管理事件狀態" })).toBeVisible();
  await noOverflow(page);
});

test("帳號、資料、垃圾桶、診斷、離線與錯誤狀態有明確回復入口", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 430, height: 932 });
  await enterDemo(page, "#/settings/account");
  await expect(page.getByRole("heading", { name: "帳號與同步" })).toBeVisible();
  await expect(page.getByText("等待同步")).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("account-sync.png"), fullPage: true });
  await page.goto("/#/settings/data");
  await expect(page.getByRole("button", { name: /匯出完整 JSON 備份/ })).toBeVisible();
  await page.goto("/#/settings/trash");
  await expect(page.getByRole("heading", { name: "垃圾桶", exact: true })).toBeVisible();
  await page.goto("/#/diagnostics/info");
  await expect(page.getByText("Local DB Schema")).toBeVisible();
  await expect(page.getByText("已知限制", { exact: false }).first()).toBeVisible();
  await page.goto("/#/assignments/not-a-real-id");
  await expect(page.getByText(/這份作業不存在/)).toBeVisible();
  await expect(page.getByRole("link", { name: /返回作業列表/ })).toBeVisible();
  const onlineOrigin = new URL(page.url()).origin;
  await page.evaluate(async () => {
    if (!("serviceWorker" in navigator)) throw new Error("Service Worker unavailable");
    await navigator.serviceWorker.ready;
  });
  await page.context().setOffline(true);
  await page.goto(`${onlineOrigin}/#/settings/account`);
  expect(new URL(page.url()).origin).toBe(onlineOrigin);
  expect(page.url()).not.toContain("flowday.local");
  expect(await page.evaluate(() => performance
    .getEntriesByType("resource")
    .some(({ name }) => name.includes("flowday.local")))).toBe(false);
  await expect(page.getByText(/離線|雲端暫時無法使用|等待同步/).first()).toBeVisible();
  await noOverflow(page);
});

test("320px 大字體 onboarding 欄位在深淺模式都不超出內容寬度", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/#/");
  await page.waitForLoadState("domcontentloaded");
  const legacyEmpty = page.getByRole("button", { name: "建立空白帳號" });
  if (await legacyEmpty.isVisible().catch(() => false)) await legacyEmpty.click();
  await expect(page.locator(".onboarding-name input")).toBeVisible();
  await page.addStyleTag({ content: "html { font-size: 125% !important; }" });
  for (const colorScheme of ["dark", "light"]) {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await onboardingFieldFits(page);
    await noOverflow(page);
  }
});

test("320px 首次使用、大字體與空白帳號選擇不溢位", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/#/");
  await page.waitForLoadState("domcontentloaded");
  await page.addStyleTag({ content: "html { font-size: 125% !important; }" });
  await noOverflow(page);
  await page.screenshot({ path: testInfo.outputPath("first-use-320-large-text.png"), fullPage: true });
  const legacyEmpty = page.getByRole("button", { name: "建立空白帳號" });
  if (await legacyEmpty.isVisible().catch(() => false)) {
    await legacyEmpty.click();
    await expect(page.getByRole("button", { name: "進入 Flowday" })).toBeVisible();
  }
  const enter = page.getByRole("button", { name: "進入 Flowday" });
  if (await enter.isVisible().catch(() => false)) {
    await page.getByRole("radio", { name: /建立空白帳號/ }).check();
    await enter.click();
  }
  await expect(page.locator(".bottom-nav")).toBeVisible();
  await noOverflow(page);
});

test("已完成、通知、資料、垃圾桶、診斷與安全錯誤頁維持同一視覺系統", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await enterDemo(page, "#/assignments/completed");
  await expect(page.getByRole("heading", { name: "已完成作業", exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("completed-assignments.png"), fullPage: true });
  await page.goto("/#/notifications");
  await expect(page.getByRole("heading", { name: "通知中心" })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("notifications.png"), fullPage: true });
  await page.goto("/#/settings/data");
  await page.screenshot({ path: testInfo.outputPath("data-backup.png"), fullPage: true });
  await page.goto("/#/settings/trash");
  await page.screenshot({ path: testInfo.outputPath("trash.png"), fullPage: true });
  await page.goto("/#/diagnostics/info");
  await page.screenshot({ path: testInfo.outputPath("diagnostics.png"), fullPage: true });
  await page.goto("/#/assignments/not-a-real-id");
  await page.screenshot({ path: testInfo.outputPath("missing-entity.png"), fullPage: true });
  await noOverflow(page);
});

test("校務事件類型與提醒 Sheet 具有分組、數量與不遮擋 Footer", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await enterDemo(page, "#/settings/school-calendar");
  await page.getByRole("button", { name: /管理事件類型/ }).click();
  const typeSheet = page.getByRole("dialog", { name: "管理事件類型" });
  await expect(typeSheet.getByText("關閉只會停止顯示，不會刪除官方資料。")).toBeVisible();
  await expect(typeSheet.getByText(/\d+ 項/).first()).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("school-event-types.png"), fullPage: true });
  await typeSheet.getByRole("button", { name: "取消" }).click();
  await page.getByRole("button", { name: /管理提醒/ }).click();
  const reminderSheet = page.getByRole("dialog", { name: "管理校務提醒" });
  await expect(reminderSheet.getByText(/次提醒/).first()).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("school-reminders.png"), fullPage: true });
  await reminderSheet.getByRole("button", { name: "取消" }).click();
  await noOverflow(page);
});

test("淺色、深色與大字體皆不產生水平溢位", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await enterDemo(page, "#/settings");
  await page.addStyleTag({ content: "html { font-size: 125% !important; }" });
  await noOverflow(page);
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
  await page.reload();
  await noOverflow(page);
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await page.reload();
  await noOverflow(page);
});

test("搜尋中控、收件匣與考試使用正式 route 且中文輸入不重建欄位", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await enterDemo(page, "#/more");
  await page.getByRole("button", { name: /搜尋 Flowday/ }).click();
  const dialog = page.getByRole("dialog", { name: "搜尋 Flowday" });
  const input = dialog.getByRole("searchbox", { name: "搜尋作業、課程、老師、教室、考試、校務與內容" });
  await input.evaluate((element) => {
    element.dataset.nodeIdentity = "composition-preserved";
    element.dispatchEvent(new CompositionEvent("compositionstart", { data: "作" }));
    element.value = "作業";
    element.dispatchEvent(new InputEvent("input", { data: "業", inputType: "insertCompositionText" }));
    element.dispatchEvent(new CompositionEvent("compositionend", { data: "作業" }));
  });
  await expect(input).toHaveAttribute("data-node-identity", "composition-preserved");
  await expect(dialog.getByText(/找到 \d+ 項|沒有符合這個查詢的內容/)).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("command-center.png") });
  await dialog.getByRole("button", { name: "關閉" }).click();

  await page.goto("/#/inbox");
  await expect(page.getByRole("heading", { name: "收件匣", exact: true })).toBeVisible();
  await noOverflow(page);
  await page.goto("/#/exams");
  await expect(page.getByRole("heading", { name: "考試", exact: true })).toBeVisible();
  await noOverflow(page);
});
