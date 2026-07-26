import { showToast } from "../components/feedback.js";
import { backHeader } from "../components/ui.js";
import { buildSchoolCalendarIcs, downloadSchoolCalendarIcs } from "../school-calendar/ics.js";
import { getSchoolCalendarState, selectSchoolCalendarEvents } from "../school-calendar/store.js";
import { html, qs, raw, setHTML } from "../utils/dom.js";

function selectedEvents(root) {
  const scope = root.querySelector('input[name="exportScope"]:checked')?.value ?? "semester";
  const calendar = getSchoolCalendarState();
  let events = scope === "all"
    ? selectSchoolCalendarEvents({
        includeHidden: true,
        semester: "all",
        filter: "all",
        searchQuery: "",
        includeOtherAudiences: true,
      })
    : selectSchoolCalendarEvents({
        includeHidden: true,
        semester: calendar.ui.semester === "all" ? "115-1" : calendar.ui.semester,
        filter: "all",
        searchQuery: "",
        includeOtherAudiences: true,
      });
  if (qs("[name='excludeHandled']", root)?.checked) {
    events = events.filter((event) => event.userStatus !== "handled");
  }
  if (qs("[name='excludeHidden']", root)?.checked) {
    events = events.filter((event) => !event.isHidden);
  }
  return events;
}

function updateCount(root) {
  const events = selectedEvents(root);
  qs("[data-export-count]", root).textContent = `${events.length} 項事件`;
  qs("[data-export-confirm]", root).disabled = events.length === 0;
}

export function renderSchoolCalendarExport(root) {
  const calendar = getSchoolCalendarState();
  setHTML(root, html`
    <div class="page settings-subpage school-export-page">
      ${backHeader("匯出 Apple 行事曆", "/school-calendar")}
      <section class="status-summary card">
        <span class="eyebrow">匯出預覽</span>
        <strong data-export-count>0 項事件</strong>
        <p>事件數量會依下方範圍更新；確認後才會建立 .ics 檔案並交給 iOS。</p>
      </section>
      <section class="page-section">
        <div class="section-heading"><h2>匯出範圍</h2></div>
        <div class="settings-group">
          <label class="settings-row"><span>目前學期（${calendar.ui.semester === "all" ? "115-1" : calendar.ui.semester}）</span><input type="radio" name="exportScope" value="semester" checked /></label>
          <label class="settings-row"><span>115 全學年</span><input type="radio" name="exportScope" value="all" /></label>
          <label class="settings-row"><span>排除已處理</span><span class="switch"><input type="checkbox" name="excludeHandled" /><span class="switch-track"></span></span></label>
          <label class="settings-row"><span>排除已隱藏</span><span class="switch"><input type="checkbox" name="excludeHidden" checked /><span class="switch-track"></span></span></label>
        </div>
      </section>
      <section class="school-export-warning" role="note">
        <strong>可能產生重複事件</strong>
        <p>Flowday 使用穩定 UID，但無法偵測 Apple 行事曆中所有手動匯入的既有事件。</p>
      </section>
      <button class="button primary full" type="button" data-export-confirm>下載 .ics</button>
      <details class="school-export-preview">
        <summary>預覽 ICS 技術摘要</summary>
        <pre data-ics-preview></pre>
      </details>
    </div>
  `);
  const refresh = () => {
    updateCount(root);
    const preview = buildSchoolCalendarIcs(selectedEvents(root)).split("\r\n").slice(0, 16).join("\n");
    qs("[data-ics-preview]", root).textContent = preview;
  };
  root.querySelectorAll('input[name="exportScope"], input[type="checkbox"]').forEach((input) => {
    input.addEventListener("change", refresh);
  });
  qs("[data-export-confirm]", root).addEventListener("click", () => {
    const events = selectedEvents(root);
    const result = downloadSchoolCalendarIcs(events, {
      filename: `flowday-stust-115-${events.length}.ics`,
    });
    showToast(result.ok
      ? `已建立 ${events.length} 項 Apple 行事曆事件`
      : "目前瀏覽器無法直接下載，請使用預覽內容手動儲存");
  });
  refresh();
}
