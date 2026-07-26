import { icon } from "../components/icons.js";
import { showToast } from "../components/feedback.js";
import {
  assignmentCard,
  checkMarkup,
  courseStyle,
  emptyState,
  progressMarkup,
} from "../components/ui.js";
import { openAddMenu } from "../modals/add-menu.js";
import { openConfirm } from "../modals/sheet.js";
import { navigate } from "../router.js";
import { runOperation } from "../diagnostics/operations.js";
import {
  completeAssignment,
  reopenAssignment,
  toggleSubtask,
} from "../data/durable-actions.js";
import { CATEGORY_LABELS, IMPORTANCE_LABELS } from "../school-calendar/constants.js";
import {
  schoolEventDateLabel,
  schoolEventDistanceLabel,
} from "../school-calendar/selectors.js";
import {
  selectHomeSchoolReminders,
  setSchoolCalendarUi,
} from "../school-calendar/store.js";
import {
  getAssignment,
  getCourse,
  getState,
  selectFocusAssignment,
  selectTasksForDate,
  updateUi,
} from "../state.js";
import {
  dueLabel,
  getDayDistance,
  greeting,
  todayHeading,
  todayKey,
  tomorrowKey,
} from "../utils/date.js";
import { html, qs, raw, setHTML } from "../utils/dom.js";
import { setAssignmentFilter } from "./assignments.js";

function renderFocusCard(assignment) {
  const course = getCourse(assignment.courseId);
  const nextStep = assignment.subtasks.find((task) => task.id === assignment.nextStepId && !task.done)
    ?? assignment.subtasks.find((task) => !task.done);
  return raw(html`
    <article
      class="focus-card"
      role="link"
      tabindex="0"
      data-assignment-id="${assignment.id}"
      aria-label="查看最重要作業：${assignment.title}"
    >
      <div>
        <div class="eyebrow">現在最重要</div>
        <div class="focus-card-course" style="${courseStyle(course)}">
          <span class="course-dot"></span>
          <span>${course?.name ?? "未分類課程"} · ${dueLabel(assignment.dueAt, assignment.status)}</span>
        </div>
        <h2>${assignment.title}</h2>
      </div>
      <div class="focus-next">
        <span>下一步</span>
        <strong>${nextStep?.title ?? "確認並安排下一個步驟"}</strong>
      </div>
      <div class="focus-progress">
        ${progressMarkup(assignment.progress)}
        ${assignment.progressLabel
          ? raw(html`<strong>${assignment.progressLabel}</strong>`)
          : ""}
      </div>
    </article>
  `);
}

function todayTasks() {
  return selectTasksForDate(todayKey());
}

function renderScheduledTasks(
  tasks,
  emptyTitle = "今天沒有安排任務",
  { completedControl = false, showCompleted = false } = {},
) {
  if (!tasks.length) {
    return emptyState({
      title: emptyTitle,
      description: "可以休息，或從即將到期的作業中選一項開始。",
      actionLabel: "查看即將到期",
      action: "scroll-upcoming",
    });
  }

  const pending = tasks.filter((task) => !task.done);
  const completed = tasks.filter((task) => task.done);
  const visible = completedControl && !showCompleted ? pending : [...pending, ...completed];
  return raw(html`
    ${completedControl && !pending.length
      ? raw(html`<div class="today-complete-message">今天的任務已完成</div>`)
      : ""}
    ${visible.length
      ? raw(html`
          <div class="today-list">
            ${visible.map((task) => raw(html`
              <div class="today-task ${task.done ? "is-done" : ""}" data-today-row="${task.id}">
                ${checkMarkup({
                  checked: task.done,
                  label: task.title,
                  assignmentId: task.assignmentId,
                  itemId: task.id,
                  type: "today",
                })}
                <div class="task-copy">
                  <strong>${task.title}</strong>
                  <span>${task.assignmentTitle}</span>
                </div>
              </div>
            `))}
          </div>
        `)
      : ""}
    ${completedControl && completed.length
      ? raw(html`
          <button class="completed-toggle" type="button" data-action="toggle-completed">
            ${showCompleted ? "收合已完成" : `查看已完成（${completed.length}）`}
          </button>
        `)
      : ""}
  `);
}

function renderUpcoming(assignments) {
  const eligible = assignments
    .filter((assignment) => {
      const distance = getDayDistance(assignment.dueAt);
      return assignment.status !== "已完成" && distance >= 1 && distance <= 7;
    })
    .sort((a, b) => a.dueAt.localeCompare(b.dueAt));
  const visible = eligible.slice(0, 3);
  return visible.length
    ? raw(html`
        <div class="stack">
          ${visible.map((assignment) => assignmentCard(assignment, getCourse(assignment.courseId)))}
        </div>
        ${eligible.length > visible.length
          ? raw(html`
              <button class="completed-toggle" type="button" data-action="view-all-upcoming">
                查看其餘 ${eligible.length - visible.length} 份
              </button>
            `)
          : ""}
      `)
    : raw(html`<div class="card note-card"><p>接下來 7 天沒有其他作業到期。</p></div>`);
}

function renderSchoolCalendarReminders() {
  const events = selectHomeSchoolReminders(3);
  if (!events.length) {
    return raw(html`
      <div class="school-reminder-empty card">
        <p>目前沒有近期需要處理的校務事件。</p>
      </div>
    `);
  }
  return raw(html`
    <div class="home-school-reminders">
      ${events.map((event) => raw(html`
        <button
          class="home-school-reminder"
          type="button"
          data-home-school-event="${event.id}"
          aria-label="${event.title}，${schoolEventDateLabel(event, { includeYear: true })}，${IMPORTANCE_LABELS[event.importance]}"
        >
          <span class="home-school-reminder-main">
            <strong>${event.title}</strong>
            <small>${schoolEventDateLabel(event)}・${schoolEventDistanceLabel(event)}</small>
          </span>
          <span class="home-school-reminder-meta">
            ${IMPORTANCE_LABELS[event.importance]}
            <small>${CATEGORY_LABELS[event.category]}</small>
          </span>
        </button>
      `))}
    </div>
  `);
}

export function renderHome(root) {
  const { assignments, preferences, ui } = getState();
  const active = assignments.filter((assignment) => assignment.status !== "已完成");
  const focus = selectFocusAssignment();
  const overdue = active.filter((assignment) => getDayDistance(assignment.dueAt) < 0);
  const today = todayTasks();
  const tomorrow = selectTasksForDate(tomorrowKey());

  setHTML(
    root,
    html`
      <div class="page home-page">
        <header class="page-header home-greeting">
          <div>
            <p class="date">${todayHeading()}</p>
            <h1>
              ${preferences.greetingEnabled
                ? `${greeting()}${preferences.displayName ? `，${preferences.displayName}` : ""}`
                : "今天"}
            </h1>
          </div>
          <button class="icon-button primary" type="button" data-action="add-assignment" aria-label="新增內容">
            ${raw(icon("plus"))}
          </button>
        </header>

        ${focus
          ? renderFocusCard(focus)
          : emptyState({
              title: "目前沒有進行中的作業",
              description: "新增一份作業，開始安排接下來的進度。",
              actionLabel: "新增作業",
              action: "add-assignment",
            })}

        <section class="page-section">
          <div class="section-heading">
            <h2>今天</h2>
            <span class="section-count">${today.filter((task) => !task.done).length} 項待完成</span>
          </div>
          ${renderScheduledTasks(today, "今天沒有安排任務", {
            completedControl: true,
            showCompleted: ui.home?.showCompleted,
          })}
        </section>

        ${tomorrow.length
          ? raw(html`
              <section class="page-section">
                <div class="section-heading">
                  <h2>明天</h2>
                  <span class="section-count">${tomorrow.filter((task) => !task.done).length} 項</span>
                </div>
                ${renderScheduledTasks(tomorrow, "明天沒有安排任務")}
              </section>
            `)
          : ""}

        <section class="page-section school-reminder-section">
          <div class="section-heading">
            <h2>校務提醒</h2>
            <button class="text-button" type="button" data-action="view-school-calendar">
              查看全部
            </button>
          </div>
          ${renderSchoolCalendarReminders()}
        </section>

        ${overdue.length
          ? raw(html`
              <section class="page-section">
                <div class="overdue-summary-row card">
                  <span>${overdue.length} 份作業已逾期</span>
                  <button class="text-button" type="button" data-action="view-overdue">查看</button>
                </div>
              </section>
            `)
          : ""}

        <section class="page-section" id="upcoming-section">
          <div class="section-heading">
            <h2>即將到期</h2>
          </div>
          ${renderUpcoming(assignments)}
        </section>
      </div>
    `,
  );

  bindHome(root);
}

function bindHome(root) {
  qs("[data-action='add-assignment']", root)?.addEventListener("click", () => openAddMenu());
  qs("[data-action='view-overdue']", root)?.addEventListener("click", () => {
    setAssignmentFilter("已逾期");
    navigate("/assignments");
  });
  qs("[data-action='view-all-upcoming']", root)?.addEventListener("click", () =>
    navigate("/assignments"),
  );
  qs("[data-action='view-school-calendar']", root)?.addEventListener("click", () =>
    navigate("/school-calendar"),
  );
  root.querySelectorAll("[data-home-school-event]").forEach((button) => {
    button.addEventListener("click", () => {
      setSchoolCalendarUi({ filter: "all", searchQuery: "", selectedDate: "" });
      navigate("/school-calendar");
    });
  });
  qs("[data-action='scroll-upcoming']", root)?.addEventListener("click", () =>
    qs("#upcoming-section", root)?.scrollIntoView({ behavior: "smooth" }),
  );
  qs("[data-action='toggle-completed']", root)?.addEventListener("click", () => {
    updateUi("home", { showCompleted: !getState().ui.home?.showCompleted });
    renderHome(root);
  });

  root.querySelectorAll("[role='link'][data-assignment-id]").forEach((card) => {
    const open = () => navigate(`/assignments/${card.dataset.assignmentId}`);
    card.addEventListener("click", open);
    card.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        open();
      }
    });
  });

  root.querySelectorAll("[data-check-type='today']").forEach((input) => {
    input.addEventListener("change", async () => {
      const wasDone = !input.checked;
      const result = await runOperation({
        key: `task:toggle:${input.dataset.assignmentId}:${input.dataset.itemId}`,
        label: input.checked ? "完成今日任務" : "恢復今日任務",
        location: "首頁 → 今天",
        blockedAction: input.checked ? "完成今日任務" : "恢復今日任務",
        recommendation: "原本任務狀態仍保留；請稍後再試。",
        execute: () => toggleSubtask(
          input.dataset.assignmentId,
          input.dataset.itemId,
          input.checked,
        ),
      });
      if (!result.ok) {
        input.checked = wasDone;
        return;
      }
      renderHome(root);
      showToast(input.checked ? "已完成今日任務" : "已恢復今日任務", {
        actionLabel: "復原",
        onAction: async () => {
          await runOperation({
            key: `task:undo:${input.dataset.assignmentId}:${input.dataset.itemId}`,
            label: "復原今日任務",
            location: "首頁 → 今天",
            blockedAction: "復原剛才的完成操作",
            recommendation: "請進入作業詳情確認目前狀態。",
            execute: () => toggleSubtask(
              input.dataset.assignmentId,
              input.dataset.itemId,
              wasDone,
            ),
          });
          renderHome(root);
        },
      });
      if (input.checked) offerCompletionFromHome(input.dataset.assignmentId, root);
    });
  });
}

function offerCompletionFromHome(assignmentId, root) {
  const assignment = getAssignment(assignmentId);
  if (!assignment || assignment.status === "已完成" || assignment.actualProgress !== 100) return;
  openConfirm({
    title: "所有項目都已完成",
    message: `要將「${assignment.title}」標記為已完成嗎？`,
    confirmLabel: "標記完成",
    cancelLabel: "稍後再說",
    onConfirm: async () => {
      const result = await runOperation({
        key: `assignment:complete:${assignmentId}`,
        label: "標記作業完成",
        location: "首頁",
        blockedAction: `將「${assignment.title}」標記完成`,
        recommendation: "作業仍保留在未完成列表；請稍後再試。",
        execute: () => completeAssignment(assignmentId),
      });
      if (!result.ok) return;
      renderHome(root);
      showToast("作業已移到已完成作業", {
        actionLabel: "復原",
        onAction: async () => {
          await runOperation({
            key: `assignment:reopen:${assignmentId}`,
            label: "復原完成作業",
            location: "首頁",
            blockedAction: `重新開啟「${assignment.title}」`,
            recommendation: "請到已完成作業頁確認目前狀態。",
            execute: () => reopenAssignment(assignmentId),
          });
          renderHome(root);
        },
      });
    },
  });
}
