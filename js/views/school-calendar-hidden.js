import { showToast } from "../components/feedback.js";
import { backHeader } from "../components/ui.js";
import { runOperation, withPendingButton } from "../diagnostics/operations.js";
import {
  hideSchoolEventDurable,
  markSchoolEventHandledDurable,
  updateSchoolEventStateDurable,
} from "../school-calendar/durable-store.js";
import { DEFAULT_REMINDER_PRESETS } from "../school-calendar/constants.js";
import { schoolEventDateLabel } from "../school-calendar/selectors.js";
import { getSchoolCalendarState } from "../school-calendar/store.js";
import { html, qs, raw, setHTML } from "../utils/dom.js";

function sameOffsets(left = [], right = []) {
  return JSON.stringify([...left].sort((a, b) => b - a))
    === JSON.stringify([...right].sort((a, b) => b - a));
}

function stateGroups() {
  const events = getSchoolCalendarState().events;
  return [
    {
      key: "hidden",
      title: "已隱藏事件",
      description: "隱藏只停止顯示，不代表已處理。",
      events: events.filter((event) => event.isHidden),
      action: "恢復顯示",
    },
    {
      key: "handled",
      title: "已處理事件",
      description: "可恢復成尚未處理，官方事件不會被刪除。",
      events: events.filter((event) => event.userStatus === "handled"),
      action: "恢復未處理",
    },
    {
      key: "snoozed",
      title: "稍後提醒",
      description: "延後提醒不會改變事件的處理狀態。",
      events: events.filter((event) => event.reminderState === "snoozed"),
      action: "取消稍後提醒",
    },
    {
      key: "custom",
      title: "自訂提醒",
      description: "顯示與重要程度預設不同的事件提醒。",
      events: events.filter((event) =>
        !sameOffsets(event.reminderPreset, DEFAULT_REMINDER_PRESETS[event.importance])),
      action: "恢復預設",
    },
    {
      key: "changed",
      title: "官方來源已變更",
      description: "官方資料更新後保留原本的使用者狀態。",
      events: events.filter((event) => event.sourceChanged),
      action: "",
    },
  ];
}

function groupMarkup(group) {
  return raw(html`
    <details class="school-state-group" data-state-group="${group.key}" ${group.key === "hidden" ? raw("open") : ""}>
      <summary>
        <span><strong>${group.title}</strong><small>${group.description}</small></span>
        <span>${group.events.length} 項</span>
      </summary>
      ${group.events.length
        ? raw(html`
            <div class="settings-group school-state-list">
              ${group.events.map((event) => raw(html`
                <article
                  class="school-state-row"
                  data-school-state-event="${event.id}"
                  data-school-state-search="${event.title} ${schoolEventDateLabel(event)}"
                >
                  <div>
                    <strong>${event.title}</strong>
                    <span>${schoolEventDateLabel(event)}</span>
                  </div>
                  ${group.action
                    ? raw(html`<button class="button secondary" type="button" data-state-action="${group.key}">${group.action}</button>`)
                    : raw('<span class="status-badge is-review">請確認</span>')}
                </article>
              `))}
            </div>
          `)
        : raw(html`<p class="school-state-empty">目前沒有${group.title}。</p>`)}
    </details>
  `);
}

async function applyStateAction(eventId, action) {
  if (action === "hidden") return hideSchoolEventDurable(eventId, false);
  if (action === "handled") return markSchoolEventHandledDurable(eventId, false);
  if (action === "snoozed") {
    return updateSchoolEventStateDurable(eventId, {
      snoozedUntil: null,
      reminderState: "scheduled",
    });
  }
  if (action === "custom") {
    const event = getSchoolCalendarState().events.find((item) => item.id === eventId);
    return updateSchoolEventStateDurable(eventId, {
      reminderPreset: DEFAULT_REMINDER_PRESETS[event?.importance] ?? [],
      remindersEnabled: true,
      reminderState: "scheduled",
    });
  }
  return false;
}

async function schoolStateOperation({
  key,
  label,
  blockedAction,
  button,
  execute,
}) {
  return withPendingButton(button, "處理中…", () => runOperation({
    key,
    label,
    location: "設定 → 校務行事曆 → 管理事件狀態",
    blockedAction,
    reason: "校務事件的個人狀態目前無法安全寫入",
    recommendation: "官方事件不會被刪除；請保留此頁並稍後再試。",
    routeSensitive: false,
    execute: async () => {
      const result = await execute();
      if (result === false) throw new Error("School event state was not persisted");
      return result;
    },
  }));
}

export function renderHiddenSchoolEvents(root) {
  const groups = stateGroups();
  const hidden = groups.find((group) => group.key === "hidden");
  setHTML(root, html`
    <div class="page settings-subpage hidden-school-events-page">
      ${backHeader("管理事件狀態", "/settings/school-calendar", hidden.events.length
        ? raw(html`<button class="text-button" type="button" data-restore-all>全部恢復</button>`)
        : "")}
      <label class="school-calendar-search">
        <span class="sr-only">搜尋事件狀態</span>
        <input type="search" placeholder="搜尋事件" data-state-search />
      </label>
      <div class="school-state-groups">
        ${groups.map(groupMarkup)}
      </div>
    </div>
  `);

  root.querySelectorAll("[data-school-state-event]").forEach((row) => {
    qs("[data-state-action]", row)?.addEventListener("click", async (event) => {
      const operation = await schoolStateOperation({
        key: `school-event-state:${row.dataset.schoolStateEvent}:${event.currentTarget.dataset.stateAction}`,
        label: "更新校務事件狀態",
        blockedAction: "套用選取的事件狀態",
        button: event.currentTarget,
        execute: () => applyStateAction(
          row.dataset.schoolStateEvent,
          event.currentTarget.dataset.stateAction,
        ),
      });
      if (!operation.ok) return;
      showToast("事件狀態已更新");
      renderHiddenSchoolEvents(root);
    });
  });
  qs("[data-restore-all]", root)?.addEventListener("click", async (event) => {
    const operation = await schoolStateOperation({
      key: "school-event-state:restore-all",
      label: "恢復全部隱藏事件",
      blockedAction: "恢復所有隱藏事件",
      button: event.currentTarget,
      execute: async () => {
        const results = [];
        for (const item of hidden.events) {
          results.push(await hideSchoolEventDurable(item.id, false));
        }
        if (results.some((result) => result === false)) return false;
        return results;
      },
    });
    if (!operation.ok) return;
    showToast(`已恢復 ${hidden.events.length} 項隱藏事件`);
    renderHiddenSchoolEvents(root);
  });
  qs("[data-state-search]", root)?.addEventListener("input", (event) => {
    const query = event.currentTarget.value.trim().toLocaleLowerCase("zh-Hant");
    root.querySelectorAll("[data-school-state-event]").forEach((row) => {
      row.hidden = !row.dataset.schoolStateSearch.toLocaleLowerCase("zh-Hant").includes(query);
    });
  });
}
