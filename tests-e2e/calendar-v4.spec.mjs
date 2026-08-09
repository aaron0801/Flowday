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

async function enterDemo(page, route) {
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

  if (!page.url().includes(route)) await page.goto(`/${route}`);
  await expect(page.getByRole("heading", { name: "行事曆", exact: true })).toBeVisible();
}

async function expectNoHorizontalOverflow(page) {
  const overflow = await page.evaluate(() => ({
    document: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    body: document.body.scrollWidth - document.body.clientWidth,
  }));
  expect(overflow.document).toBeLessThanOrEqual(1);
  expect(overflow.body).toBeLessThanOrEqual(1);
}

test("375px 行事曆篩選、日期、事件與返回保留同一工作狀態", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await enterDemo(page, "#/calendar");

  await page.getByRole("button", { name: "今天", exact: true }).click();
  const today = page.locator('[data-agenda-date][aria-current="date"]');
  await expect(today).toHaveAttribute("aria-pressed", "true");

  await page.getByRole("button", { name: /篩選行事曆/ }).click();
  const sheet = page.getByRole("dialog", { name: "篩選行事曆" });
  await expect(sheet).toBeVisible();
  await expect(sheet.locator('input[name="calendarType"]')).toHaveCount(9);

  const typeInputs = sheet.locator('input[name="calendarType"]');
  for (let index = 0; index < await typeInputs.count(); index += 1) {
    await typeInputs.nth(index).uncheck();
  }
  await sheet.locator('input[name="calendarType"][value="assignment"]').check();

  const courseRadio = sheet.locator('input[name="calendarCourse"]:not([value=""])').first();
  const courseRow = courseRadio.locator("xpath=..");
  const courseName = (await courseRow.locator("span").first().textContent())?.trim();
  expect(courseName).toBeTruthy();
  await courseRadio.check();

  const touchHeights = await sheet.locator("label.settings-row").evaluateAll((rows) => (
    rows.map((row) => row.getBoundingClientRect().height)
  ));
  expect(Math.min(...touchHeights)).toBeGreaterThanOrEqual(44);

  await page.getByRole("button", { name: "套用", exact: true }).click();
  await expect(sheet).toBeHidden();
  await expect(page.locator(".calendar-filter-summary")).toContainText("顯示 1/9 種類型");
  await expect(page.locator(".calendar-filter-summary")).toContainText(courseName);

  const eventDate = page.locator(".agenda-month-day:has(small)").first();
  await expect(eventDate).toBeVisible();
  const selectedDate = await eventDate.getAttribute("data-agenda-date");
  expect(selectedDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  await eventDate.click();
  await expect(page.locator(`[data-agenda-date="${selectedDate}"]`)).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  await page.locator('[data-calendar-mode="day"]').click();
  await expect(page.locator('[data-calendar-mode="day"]')).toHaveAttribute("aria-pressed", "true");
  const selectedHeading = (await page.locator("#agenda-selected-heading").textContent())?.trim();
  expect(selectedHeading).toBeTruthy();

  const eventControl = page.locator(".agenda-selected-date [data-agenda-open]").first();
  await expect(eventControl).toBeVisible();
  await eventControl.click();
  await page.waitForFunction(() => location.hash !== "#/calendar");
  await expect(page.getByRole("heading", { name: "行事曆", exact: true })).toBeHidden();

  await page.goBack();
  await expect(page.getByRole("heading", { name: "行事曆", exact: true })).toBeVisible();
  await expect(page.locator('[data-calendar-mode="day"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#agenda-selected-heading")).toHaveText(selectedHeading);
  await expect(page.locator(".calendar-filter-summary")).toContainText("顯示 1/9 種類型");
  await expect(page.locator(".calendar-filter-summary")).toContainText(courseName);

  await page.locator('[data-calendar-mode="month"]').click();
  await expect(page.locator(`[data-agenda-date="${selectedDate}"]`)).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expectNoHorizontalOverflow(page);
  await page.screenshot({ path: testInfo.outputPath("calendar-filter-return-375.png"), fullPage: true });
});
