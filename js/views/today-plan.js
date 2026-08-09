import { showToast } from "../components/feedback.js";
import { icon } from "../components/icons.js";
import { runOperation } from "../diagnostics/operations.js";
import {
  moveTodayPlanTask,
  scheduleTask,
  toggleSubtask,
  unscheduleTask,
  updateTodayPlanTaskSettings,
} from "../data/durable-actions.js";
import { agendaRuntimeSnapshot } from "../agenda/runtime.js";
import {
  createAgendaItemViewModel,
} from "../agenda/model.js";
import { materializeTimetableEntries } from "../agenda/selectors.js";
import {
  findFreeWindows,
  recommendForFreeWindow,
  selectTodayPlan,
  summarizeWorkload,
} from "../planning/today-plan.js";
import { getState } from "../state.js";
import { formatLocalDate, localDateKey, tomorrowKey } from "../utils/date.js";
import { html, raw, setHTML } from "../utils/dom.js";

function workloadLabel(summary) {
  if (!summary.itemCount) return "0 項・今天尚未安排";
  if (!summary.estimatedMinutes) return `${summary.itemCount} 項・仍有未估時事項`;
  return `${summary.itemCount} 項・約 ${summary.estimatedHours} 小時${summary.unknownCount ? `・${summary.unknownCount} 項未估時` : ""}`;
}

function workloadStatusLabel(summary) {
  if (!summary.itemCount) return "可從作業加入今天";
  if (summary.load === "overloaded") return "今天工作量可能過多";
  if (summary.load === "heavy") return "今天安排較滿";
  return "今天安排仍可調整";
}

function candidateTaskItems(assignments = [], reference = new Date()) {
  const today = localDateKey(reference);
  return assignments.flatMap((assignment) => assignment.subtasks
    .filter((task) => !task.done && task.scheduledDate !== today)
    .map((task) => createAgendaItemViewModel({
      id: task.id,
      sourceId: task.id,
      sourceType: "assignment-task",
      title: task.title,
      subtitle: assignment.title,
      category: "assignment-task",
      categoryLabel: "製作步驟",
      status: "pending",
      statusLabel: task.scheduledDate ? `已安排 ${task.scheduledDate}` : "尚未安排",
      priority: assignment.priority,
      route: `/assignments/${encodeURIComponent(assignment.id)}`,
      metadata: {
        assignmentId: assignment.id,
        assignmentTitle: assignment.title,
        estimatedMinutes: task.estimatedMinutes ?? null,
      },
    })));
}

export function todayPlanViewModel({
  items = [],
  timetableEntries = [],
  assignments = [],
  reference = new Date(),
  weekStart = "monday",
} = {}) {
  const timetableItems = materializeTimetableEntries(timetableEntries, {
    reference,
    weekStart,
  });
  const combined = [...items, ...timetableItems];
  const todayItems = selectTodayPlan(combined, { reference, includeCompleted: false });
  const fixedItems = todayItems.filter((item) => (
    item.sourceType === "timetable" || item.startTime
  ));
  const flexibleItems = todayItems.filter((item) => !fixedItems.includes(item));
  const freeWindows = findFreeWindows(fixedItems);
  const candidates = candidateTaskItems(assignments, reference);
  const recommendations = [];
  const usedIds = new Set();
  freeWindows.forEach((window) => {
    const match = recommendForFreeWindow(candidates, window)
      .find((item) => !usedIds.has(item.id));
    if (!match) return;
    usedIds.add(match.id);
    recommendations.push({ window, item: match });
  });
  return Object.freeze({
    date: localDateKey(reference),
    dateLabel: formatLocalDate(localDateKey(reference), {
      year: "numeric",
      weekday: "long",
    }),
    items: todayItems,
    fixedItems,
    flexibleItems,
    workload: summarizeWorkload(todayItems),
    freeWindows,
    recommendations: recommendations.slice(0, 3),
  });
}

function planRow(item, {
  sortable = false,
  canMoveUp = false,
  canMoveDown = false,
} = {}) {
  const isTask = item.sourceType === "assignment-task";
  const estimatedMinutes = Number(item.metadata?.estimatedMinutes) || null;
  const settingsId = `today-plan-settings-${item.sourceId}`;
  return raw(html`
    <article class="today-plan-row">
      <a href="#${item.route || "/week"}" aria-label="${item.accessibilityLabel}">
        <span>
          <strong>${item.title}</strong>
          <small>${item.courseName || item.subtitle || item.categoryLabel}</small>
          ${isTask ? raw(html`<small class="today-plan-estimate">${estimatedMinutes ? `預估 ${estimatedMinutes} 分鐘` : "尚未設定預估時長"}</small>`) : ""}
        </span>
        <span class="today-plan-time">${item.startTime || (isTask ? "彈性" : item.statusLabel || "全天")}</span>
      </a>
      ${isTask ? raw(html`
        <div class="today-plan-actions" aria-label="${item.title}操作">
          <button type="button" data-plan-complete="${item.id}" aria-label="完成 ${item.title}">完成</button>
          <button type="button" data-plan-tomorrow="${item.id}" aria-label="將 ${item.title} 延到明天">明天</button>
          <button type="button" data-plan-remove="${item.id}" aria-label="將 ${item.title} 移出今天">移出</button>
        </div>
        <div class="today-plan-organize ${sortable ? "" : "is-settings-only"}" aria-label="調整 ${item.title} 的今天計畫順序與時間">
          ${sortable ? raw(html`
            <button type="button" data-plan-move-up="${item.sourceId}" aria-label="將 ${item.title} 上移" ${canMoveUp ? "" : raw("disabled")}>上移</button>
            <button type="button" data-plan-move-down="${item.sourceId}" aria-label="將 ${item.title} 下移" ${canMoveDown ? "" : raw("disabled")}>下移</button>
          `) : ""}
          <button type="button" data-plan-settings-toggle="${item.id}" aria-controls="${settingsId}" aria-expanded="false">調整時間</button>
        </div>
        <form class="today-plan-settings" id="${settingsId}" data-plan-settings="${item.id}" hidden>
          <label>
            <span>預計開始時間</span>
            <input name="plannedStartTime" type="time" value="${item.startTime || ""}" aria-describedby="${settingsId}-hint" />
          </label>
          <label>
            <span>預估時長（分鐘）</span>
            <input name="estimatedMinutes" type="number" inputmode="numeric" min="1" max="1440" step="1" value="${estimatedMinutes || ""}" />
          </label>
          <p id="${settingsId}-hint" class="field-hint">時間與時長都可留空；儲存失敗時原本安排不會被覆蓋。</p>
          <p class="field-error" data-plan-settings-error role="alert" hidden></p>
          <div class="today-plan-settings-actions">
            <button class="button secondary" type="reset" data-plan-settings-cancel>取消</button>
            <button class="button primary" type="submit">儲存安排</button>
          </div>
        </form>
      `) : ""}
    </article>
  `);
}

export function todayPlanMarkup(model) {
  return html`
    <div class="page today-plan-page">
      <header class="page-header back-header">
        <button class="icon-button" type="button" data-action="back" data-fallback="/" aria-label="返回首頁">
          ${raw(icon("back"))}
        </button>
        <div class="page-header-copy">
          <p>${model.dateLabel}</p>
          <h1>今天計畫</h1>
        </div>
        <a class="icon-button" href="#/focus" aria-label="開始專注計時">${raw(icon("timer"))}</a>
      </header>

      <section class="today-plan-summary" aria-label="今天工作量">
        <strong>${workloadLabel(model.workload)}</strong>
        <span>${workloadStatusLabel(model.workload)}</span>
      </section>

      ${model.fixedItems.length ? raw(html`
        <section class="page-section">
          <div class="section-heading"><h2>固定時間</h2><span class="section-count">${model.fixedItems.length} 項</span></div>
          <div class="today-plan-list">${model.fixedItems.map((item) => planRow(item))}</div>
        </section>
      `) : ""}

      <section class="page-section">
        <div class="section-heading"><h2>待完成</h2><span class="section-count">${model.flexibleItems.length} 項</span></div>
        ${model.flexibleItems.length
          ? raw(html`<div class="today-plan-list">${model.flexibleItems.map((item, index) => planRow(item, {
            sortable: item.sourceType === "assignment-task",
            canMoveUp: item.sourceType === "assignment-task"
              && model.flexibleItems.slice(0, index).some((entry) => entry.sourceType === "assignment-task"),
            canMoveDown: item.sourceType === "assignment-task"
              && model.flexibleItems.slice(index + 1).some((entry) => entry.sourceType === "assignment-task"),
          }))}</div>`)
          : raw(html`<div class="agenda-inline-empty"><span class="agenda-inline-empty-icon">${raw(icon("check"))}</span><span><strong>今天沒有待完成安排</strong><small>可從下方空檔建議加入一個步驟。</small></span></div>`)}
      </section>

      ${model.recommendations.length ? raw(html`
        <section class="page-section">
          <div class="section-heading"><h2>空檔建議</h2><span class="section-count">依預估時長</span></div>
          <div class="today-plan-recommendations">
            ${model.recommendations.map(({ window, item }) => raw(html`
              <article class="today-plan-suggestion card">
                <div><span>${window.startTime}－${window.endTime}・${window.durationMinutes} 分鐘</span><strong>${item.title}</strong><small>${item.metadata.assignmentTitle}</small></div>
                <button class="button secondary" type="button" data-plan-add="${item.id}">加入今天</button>
              </article>
            `))}
          </div>
        </section>
      `) : ""}
    </div>
  `;
}

export function renderTodayPlan(root, options = {}) {
  const reference = options.reference ?? new Date();
  const paint = ({ focusTaskId = "", focusDirection = "" } = {}) => {
    const snapshot = agendaRuntimeSnapshot();
    const model = todayPlanViewModel({
      ...snapshot,
      assignments: getState().assignments,
      reference,
    });
    setHTML(root, todayPlanMarkup(model));
    const taskByAgendaId = new Map(
      [...model.items, ...model.recommendations.map(({ item }) => item)]
        .filter((item) => item.sourceType === "assignment-task")
        .map((item) => [item.id, item]),
    );
    const flexibleTaskIds = model.flexibleItems
      .filter((item) => item.sourceType === "assignment-task")
      .map((item) => item.sourceId);
    const operate = (item, action, execute) => runOperation({
      key: `today-plan:${action}:${item.sourceId}`,
      label: `${action}今天計畫`,
      location: "首頁 → 今天計畫",
      blockedAction: `${action}「${item.title}」`,
      recommendation: "原本安排仍保留；請稍後再試。",
      execute,
    });
    root.querySelectorAll("[data-plan-complete]").forEach((button) => {
      button.addEventListener("click", async () => {
        const item = taskByAgendaId.get(button.dataset.planComplete);
        if (!item) return;
        const result = await operate(item, "完成", () => toggleSubtask(
          item.metadata.assignmentId,
          item.sourceId,
          true,
        ));
        if (result.ok) {
          showToast("今天的步驟已完成");
          paint();
        }
      });
    });
    root.querySelectorAll("[data-plan-tomorrow]").forEach((button) => {
      button.addEventListener("click", async () => {
        const item = taskByAgendaId.get(button.dataset.planTomorrow);
        if (!item) return;
        const result = await operate(item, "延到明天", () => scheduleTask(
          item.metadata.assignmentId,
          item.sourceId,
          tomorrowKey(reference),
        ));
        if (result.ok) {
          showToast("已延到明天");
          paint();
        }
      });
    });
    root.querySelectorAll("[data-plan-remove]").forEach((button) => {
      button.addEventListener("click", async () => {
        const item = taskByAgendaId.get(button.dataset.planRemove);
        if (!item) return;
        const result = await operate(item, "移出", () => unscheduleTask(
          item.metadata.assignmentId,
          item.sourceId,
        ));
        if (result.ok) {
          showToast("已移出今天計畫");
          paint();
        }
      });
    });
    root.querySelectorAll("[data-plan-add]").forEach((button) => {
      button.addEventListener("click", async () => {
        const item = taskByAgendaId.get(button.dataset.planAdd);
        if (!item) return;
        const result = await operate(item, "加入", () => scheduleTask(
          item.metadata.assignmentId,
          item.sourceId,
          model.date,
        ));
        if (result.ok) {
          showToast("已加入今天計畫");
          paint();
        }
      });
    });
    root.querySelectorAll("[data-plan-settings-toggle]").forEach((button) => {
      button.addEventListener("click", () => {
        const panel = button.closest(".today-plan-row")?.querySelector("[data-plan-settings]");
        if (!panel) return;
        const willOpen = panel.hidden;
        panel.hidden = !willOpen;
        button.setAttribute("aria-expanded", String(willOpen));
        if (willOpen) panel.querySelector("input")?.focus();
      });
    });
    root.querySelectorAll("[data-plan-settings]").forEach((form) => {
      form.addEventListener("reset", () => {
        queueMicrotask(() => {
          const errorOutput = form.querySelector("[data-plan-settings-error]");
          if (errorOutput) {
            errorOutput.textContent = "";
            errorOutput.hidden = true;
          }
          form.hidden = true;
          form.closest(".today-plan-row")
            ?.querySelector("[data-plan-settings-toggle]")
            ?.setAttribute("aria-expanded", "false");
        });
      });
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const item = taskByAgendaId.get(form.dataset.planSettings);
        if (!item || !form.reportValidity()) return;
        const submit = form.querySelector("[type='submit']");
        const errorOutput = form.querySelector("[data-plan-settings-error]");
        submit.disabled = true;
        form.setAttribute("aria-busy", "true");
        errorOutput.hidden = true;
        const values = new FormData(form);
        const result = await operate(item, "調整", () => updateTodayPlanTaskSettings(
          item.metadata.assignmentId,
          item.sourceId,
          {
            plannedStartTime: values.get("plannedStartTime"),
            estimatedMinutes: values.get("estimatedMinutes"),
          },
        ));
        if (result.ok) {
          showToast("今天安排已更新");
          paint();
          return;
        }
        submit.disabled = false;
        form.removeAttribute("aria-busy");
        errorOutput.textContent = result.error?.message || "安排未能儲存；原本資料仍保留，請稍後再試。";
        errorOutput.hidden = false;
      });
    });
    const bindMove = (selector, direction) => {
      root.querySelectorAll(selector).forEach((button) => {
        button.addEventListener("click", async () => {
          const taskId = button.dataset[direction === "up" ? "planMoveUp" : "planMoveDown"];
          const item = [...taskByAgendaId.values()].find((entry) => entry.sourceId === taskId);
          if (!item) return;
          button.disabled = true;
          const result = await operate(item, direction === "up" ? "上移" : "下移", () => (
            moveTodayPlanTask(flexibleTaskIds, taskId, direction)
          ));
          if (result.ok) {
            showToast(direction === "up" ? "已上移" : "已下移");
            paint({ focusTaskId: taskId, focusDirection: direction });
            return;
          }
          button.disabled = false;
        });
      });
    };
    bindMove("[data-plan-move-up]", "up");
    bindMove("[data-plan-move-down]", "down");
    if (focusTaskId && focusDirection) {
      root.querySelector(`[data-plan-move-${focusDirection}="${focusTaskId}"]`)?.focus();
    }
  };
  paint();
}
