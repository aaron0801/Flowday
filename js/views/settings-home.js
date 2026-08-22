import { icon } from "../components/icons.js";
import { backHeader } from "../components/ui.js";
import { APP_METADATA } from "../metadata.js?v=20";
import { healthSummary } from "../diagnostics/health-check.js";
import { flowdayRuntime } from "../platform/runtime.js";
import { getSchoolCalendarState } from "../school-calendar/store.js";
import { getState } from "../state.js";
import { html, raw, setHTML } from "../utils/dom.js";

const SETTINGS_SECTIONS = [
  ["account", "person", "帳號與同步"],
  ["personalization", "edit", "個人化"],
  ["display", "grid", "顯示與作業"],
  ["notifications", "calendar", "通知與提醒"],
  ["school-calendar", "courses", "校務行事曆"],
  ["data", "download", "資料、備份與垃圾桶"],
  ["system", "settings", "系統與診斷"],
  ["about", "info", "關於 Flowday"],
];

function sectionStatus(section) {
  const runtime = flowdayRuntime();
  const state = getState();
  if (section === "account") {
    if (runtime?.offline) return "離線使用";
    if (runtime?.authState?.status === "authenticated") return runtime.authState.user?.email ?? "已登入";
    return "未登入";
  }
  if (section === "personalization") return state.preferences.displayName || "未設定稱呼";
  if (section === "display") {
    return `${state.preferences.assignmentViewMode === "compact" ? "緊湊" : "詳細"}作業`;
  }
  if (section === "notifications") return "App 內提醒";
  if (section === "school-calendar") {
    return getSchoolCalendarState().metadata?.academicYear
      ? `${getSchoolCalendarState().metadata.academicYear} 學年度`
      : "尚未載入";
  }
  if (section === "data") return "本機優先保存";
  if (section === "system") {
    const summary = healthSummary();
    return summary.checkedAt ? `系統狀態：${summary.status}` : "可執行系統檢查";
  }
  return APP_METADATA.appVersion;
}

export function renderSettingsHome(root) {
  setHTML(root, html`
    <div class="page settings-page settings-home-page">
      ${backHeader("設定", "/more")}
      <nav class="settings-index settings-group" aria-label="Flowday 設定分類">
        ${SETTINGS_SECTIONS.map(([route, iconName, label]) => raw(html`
          <a class="settings-index-row" href="#/settings/${route}">
            <span class="settings-index-icon" aria-hidden="true">${raw(icon(iconName))}</span>
            <span class="settings-index-copy">
              <strong>${label}</strong>
              <small>${sectionStatus(route)}</small>
            </span>
            <span class="settings-index-chevron" aria-hidden="true">›</span>
          </a>
        `))}
      </nav>
    </div>
  `);
}
