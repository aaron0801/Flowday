import { icon } from "../components/icons.js";
import { openCommandCenter } from "../modals/command-center.js";
import { pageHeader } from "../components/ui.js";
import { getSchoolCalendarState } from "../school-calendar/store.js";
import { getState } from "../state.js";
import { html, raw, setHTML } from "../utils/dom.js";

function moreRow({ href, iconName, label, detail }) {
  return raw(html`
    <a class="settings-index-row" href="${href}">
      <span class="settings-index-icon" aria-hidden="true">${raw(icon(iconName))}</span>
      <span class="settings-index-copy">
        <strong>${label}</strong>
        <small>${detail}</small>
      </span>
      <span class="settings-index-chevron" aria-hidden="true">›</span>
    </a>
  `);
}

function moreActionRow({ action, iconName, label, detail }) {
  return raw(html`
    <button class="settings-index-row" type="button" data-more-action="${action}">
      <span class="settings-index-icon" aria-hidden="true">${raw(icon(iconName))}</span>
      <span class="settings-index-copy">
        <strong>${label}</strong>
        <small>${detail}</small>
      </span>
      <span class="settings-index-chevron" aria-hidden="true">›</span>
    </button>
  `);
}

export function renderMore(root) {
  const state = getState();
  const school = getSchoolCalendarState();
  const schoolDetail = school.metadata?.academicYear
    ? `${school.metadata.academicYear} 學年度・${school.events.length} 項官方事件`
    : "官方資料載入中";
  const courseDetail = state.courses.length
    ? `${state.courses.length} 門課程`
    : "尚未建立課程";

  setHTML(root, html`
    <div class="page more-page">
      ${pageHeader({ title: "更多" })}

      <section class="page-section" aria-labelledby="more-planning-heading">
        <div class="section-heading">
          <h2 id="more-planning-heading">規劃</h2>
        </div>
        <nav class="settings-index settings-group" aria-label="規劃工具">
          ${moreActionRow({
            action: "command-center",
            iconName: "search",
            label: "搜尋 Flowday",
            detail: "查找作業、考試、課程與行程",
          })}
          ${moreRow({
            href: "#/inbox",
            iconName: "list",
            label: "收件匣",
            detail: "整理快速記下但尚未分類的內容",
          })}
          ${moreRow({
            href: "#/exams",
            iconName: "assignments",
            label: "考試",
            detail: "查看考試、複習主題與攜帶物品",
          })}
          ${moreRow({
            href: "#/focus",
            iconName: "assignments",
            label: "專注計時",
            detail: "記錄 25、50 分鐘或自訂專注時段",
          })}
          ${moreRow({
            href: "#/timetable",
            iconName: "calendar",
            label: "課表",
            detail: "查看每週課程安排",
          })}
          ${moreRow({
            href: "#/semesters",
            iconName: "calendar",
            label: "學期管理",
            detail: "切換學期、搜尋歷史與複製固定課表",
          })}
          ${moreRow({
            href: "#/courses",
            iconName: "courses",
            label: "課程",
            detail: courseDetail,
          })}
          ${moreRow({
            href: "#/school-calendar",
            iconName: "calendar",
            label: "校務行事曆",
            detail: schoolDetail,
          })}
        </nav>
      </section>

      <section class="page-section" aria-labelledby="more-management-heading">
        <div class="section-heading">
          <h2 id="more-management-heading">帳號與管理</h2>
        </div>
        <nav class="settings-index settings-group" aria-label="帳號與管理">
          ${moreRow({
            href: "#/notifications",
            iconName: "info",
            label: "通知中心",
            detail: "查看作業與校務提醒",
          })}
          ${moreRow({
            href: "#/settings",
            iconName: "settings",
            label: "設定",
            detail: "帳號、顯示、資料與系統",
          })}
        </nav>
      </section>
    </div>
  `);
  root.querySelector('[data-more-action="command-center"]')?.addEventListener("click", () => {
    openCommandCenter();
  });
}
