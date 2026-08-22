import { icon } from "../components/icons.js";
import { showToast } from "../components/feedback.js";
import {
  assignmentCard,
  checkMarkup,
  courseStyle,
  progressMarkup,
} from "../components/ui.js";
import { openAddMenu } from "../modals/add-menu.js";
import { openCommandCenter } from "../modals/command-center.js";
import { openQuickAdd } from "../modals/quick-add.js";
import { openConfirm } from "../modals/sheet.js";
import { navigate } from "../router.js";
import { runOperation } from "../diagnostics/operations.js";
import { reportIssue } from "../diagnostics/diagnostics.js";
import {
  agendaRuntimeSnapshot,
  updateAgendaRouteState,
} from "../agenda/runtime.js";
import { buildHomeDashboard } from "../home/dashboard-model.js";
import { createPreclassService } from "../courses/preclass-service.js";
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
  formatLocalDate,
  getDayDistance,
  greeting,
  todayHeading,
  todayKey,
  tomorrowKey,
} from "../utils/date.js";
import { html, qs, raw, safeExternalUrl, setHTML } from "../utils/dom.js";
import { flowdayRuntime } from "../platform/runtime.js";
import { setAssignmentFilter } from "./assignments.js";

let lastPreclassFailure = "";

function readPreclassCard() {
  const repository = flowdayRuntime()?.repository;
  if (!repository?.ready) return null;
  try {
    const card = createPreclassService(repository).preclassCard({ lookaheadDays: 14 });
    lastPreclassFailure = "";
    return card;
  } catch (error) {
    const signature = String(error?.message ?? error);
    if (signature !== lastPreclassFailure) {
      lastPreclassFailure = signature;
      reportIssue({
        type: "preclass-card",
        title: "首頁暫時無法顯示課前準備",
        location: "首頁 → 下一堂課",
        blockedAction: "查看下一堂課與攜帶物品",
        reason: "課表或課前準備資料目前無法安全整理",
        recommendation: "作業與課程資料仍安全保留；可先到課表查看，稍後再回首頁。",
        severity: "警告",
        error,
        technicalSummary: signature,
      });
    }
    return null;
  }
}

function preclassDateLabel(card) {
  const date = formatLocalDate(card.date, { weekday: "short" });
  const time = [card.startTime, card.endTime].filter(Boolean).join("－");
  return [date, time].filter(Boolean).join("・");
}

export function preclassCardMarkup(card) {
  if (!card) return "";
  const onlineUrl = safeExternalUrl(card.onlineUrl);
  const unfinished = card.assignments.slice(0, 2);
  return html`
    <section class="page-section home-preclass-section" aria-labelledby="home-preclass-heading">
      <div class="section-heading">
        <h2 id="home-preclass-heading">下一堂課</h2>
        <a class="text-button" href="#/timetable">查看課表</a>
      </div>
      <article class="home-preclass-card card" style="${courseStyle({ color: card.courseColor })}">
        <div class="home-preclass-head">
          <div class="home-preclass-title">
            <span class="course-dot" aria-hidden="true"></span>
            <div>
              <strong>${card.courseName || "未命名課程"}</strong>
              <span>${preclassDateLabel(card)}</span>
            </div>
          </div>
          ${card.changed ? raw(html`<span class="status-badge warning">本次有異動</span>`) : ""}
        </div>
        <div class="home-preclass-facts" aria-label="上課資訊">
          <span>${card.room || "教室未設定"}</span>
          <span>${card.teacher || "老師未設定"}</span>
        </div>
        ${card.carryItems.length
          ? raw(html`
              <div class="home-preclass-group">
                <h3>今日需攜帶</h3>
                <div class="home-preclass-checklist">
                  ${card.carryItems.map((item) => raw(html`
                    <label class="home-preclass-check-row">
                      <input
                        type="checkbox"
                        data-preclass-carry="${item.sourceItemId}"
                        ${item.completed ? raw("checked") : ""}
                      />
                      <span>${item.content}</span>
                    </label>
                  `))}
                </div>
              </div>
            `)
          : ""}
        ${unfinished.length
          ? raw(html`
              <div class="home-preclass-group">
                <h3>這門課尚未完成</h3>
                ${unfinished.map((assignment) => raw(html`
                  <a class="home-preclass-assignment" href="#/assignments/${assignment.id}">
                    <span>${assignment.title}</span>
                    <small>${assignment.remainingTaskCount} 個步驟待處理</small>
                  </a>
                `))}
              </div>
            `)
          : ""}
        <div class="home-preclass-actions">
          <a class="button secondary" href="#/courses/${card.courseId}">課程內容</a>
          ${onlineUrl
            ? raw(html`<a class="button secondary" href="${onlineUrl}" target="_blank" rel="noopener noreferrer">開啟課程網址</a>`)
            : ""}
        </div>
      </article>
    </section>
  `;
}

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

function renderHomeBrief(dashboard) {
  const { summary } = dashboard;
  const facts = [
    summary.courseCount ? `${summary.courseCount} 堂課` : "",
    summary.pendingTodayCount ? `${summary.pendingTodayCount} 件待處理` : "",
    summary.dueTodayCount ? `${summary.dueTodayCount} 件今天到期` : "",
    summary.overdueCount ? `${summary.overdueCount} 件逾期` : "",
    summary.busiestDate
      ? `本週最忙 ${formatLocalDate(summary.busiestDate, { weekday: "short" })}`
      : "",
  ].filter(Boolean);
  return raw(html`
    <section class="home-brief" aria-labelledby="home-brief-heading">
      <div class="home-brief-summary">
        <h2 id="home-brief-heading">今日摘要</h2>
        <p>${facts.length ? facts.join("・") : "今天目前沒有必須處理的事項"}</p>
      </div>
      ${facts.length ? raw(html`
        <p class="home-assistant-copy">
          <span aria-hidden="true">Flowday</span>
          ${dashboard.assistant}
        </p>
      `) : ""}
    </section>
  `);
}

function renderHomeQuickActions() {
  return raw(html`
    <nav class="home-quick-actions" aria-label="首頁快速操作">
      <button type="button" data-action="quick-add">快速新增</button>
      <a href="#/inbox">收件匣</a>
      <a href="#/today-plan">加入今天</a>
    </nav>
  `);
}

function renderCommandEntry() {
  return raw(html`
    <button class="home-command-entry" type="button" data-action="open-command-center">
      <span aria-hidden="true">${raw(icon("search"))}</span>
      <span>
        <strong>搜尋或快速切換</strong>
        <small>作業、課程、考試、校務與智慧視圖</small>
      </span>
      <span aria-hidden="true">›</span>
    </button>
  `);
}

function renderCompactPrompt({ title, description, actionLabel, action }) {
  return raw(html`
    <div class="home-compact-prompt" role="status">
      <span class="home-compact-prompt-copy">
        <strong>${title}</strong>
        <small>${description}</small>
      </span>
      <button class="text-button" type="button" data-action="${action}">
        ${actionLabel}
      </button>
    </div>
  `);
}

function renderAgendaRows(items) {
  return raw(html`
    <div class="home-agenda-list">
      ${items.map((item) => {
        const content = raw(html`
          <span class="home-agenda-main">
            <strong>${item.title}</strong>
            <small>${item.courseName || item.categoryLabel || "事項"}</small>
          </span>
          <span class="home-agenda-meta">
            ${item.startTime || item.statusLabel}
          </span>
        `);
        return item.route
          ? raw(html`
              <a
                class="home-agenda-row"
                href="#${item.route}"
                aria-label="${item.accessibilityLabel}"
              >${content}</a>
            `)
          : raw(html`<div class="home-agenda-row">${content}</div>`);
      })}
    </div>
  `);
}

function renderScheduledTasks(
  tasks,
  emptyTitle = "今天沒有安排任務",
  { completedControl = false, showCompleted = false } = {},
) {
  if (!tasks.length) {
    return renderCompactPrompt({
      title: emptyTitle,
      description: "可從作業中挑一項排入今天。",
      actionLabel: "安排",
      action: "view-today-plan",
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
  const modules = {
    brief: true,
    preclass: true,
    focus: true,
    today: true,
    tomorrow: true,
    schoolReminders: true,
    overdue: true,
    upcoming: true,
    weekImportant: true,
    ...(preferences.homeModules ?? {}),
  };
  const active = assignments.filter((assignment) => assignment.status !== "已完成");
  const dashboard = buildHomeDashboard(agendaRuntimeSnapshot().items);
  const preclass = modules.preclass ? readPreclassCard() : null;
  const focus = selectFocusAssignment();
  const overdue = active.filter((assignment) => getDayDistance(assignment.dueAt) < 0);
  const today = todayTasks();
  const tomorrow = selectTasksForDate(tomorrowKey());
  const schoolReminders = modules.schoolReminders ? selectHomeSchoolReminders(3) : [];
  const importantThisWeek = dashboard.sections.weekImportant
    .filter((item) => (
      item.sourceId !== dashboard.focus?.sourceId
      && !schoolReminders.some((event) => event.id === item.sourceId)
    ))
    .slice(0, 3);
  const allTodayAgenda = dashboard.sections.today
    .filter((item) => (
      item.sourceType !== "assignment-task"
      && item.sourceId !== dashboard.focus?.sourceId
    ));
  const todayAgenda = allTodayAgenda.slice(0, 4);
  const hasUpcomingAssignments = active.some((assignment) => {
    const distance = getDayDistance(assignment.dueAt);
    return distance >= 1 && distance <= 7;
  });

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

        ${renderCommandEntry()}

        ${modules.brief ? renderHomeBrief(dashboard) : ""}

        ${modules.preclass ? raw(preclassCardMarkup(preclass)) : ""}

        ${modules.focus && focus ? renderFocusCard(focus) : ""}

        ${modules.today && (todayAgenda.length || today.length) ? raw(html`
          <section class="page-section">
            <div class="section-heading">
              <h2>今天</h2>
              <a class="text-button" href="#/today-plan">安排今天・${today.filter((task) => !task.done).length} 項</a>
            </div>
            ${todayAgenda.length
              ? raw(html`
                  <div class="home-today-agenda">
                    <div class="home-today-agenda-heading">
                      <h3>今日行程</h3>
                      ${allTodayAgenda.length > todayAgenda.length
                        ? raw(html`
                            <button class="text-button" type="button" data-action="view-today-agenda">
                              查看全部 ${allTodayAgenda.length} 項
                            </button>
                          `)
                        : ""}
                    </div>
                    ${renderAgendaRows(todayAgenda)}
                  </div>
                `)
              : ""}
            ${renderScheduledTasks(today, "今天沒有安排任務", {
              completedControl: true,
              showCompleted: ui.home?.showCompleted,
            })}
          </section>
        `) : ""}

        ${renderHomeQuickActions()}

        ${modules.tomorrow && tomorrow.length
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

        ${modules.schoolReminders && schoolReminders.length
          ? raw(html`
              <section class="page-section school-reminder-section">
                <div class="section-heading">
                  <h2>校務提醒</h2>
                  <button class="text-button" type="button" data-action="view-school-calendar">
                    查看全部
                  </button>
                </div>
                ${renderSchoolCalendarReminders()}
              </section>
            `)
          : ""}

        ${modules.overdue && overdue.length
          ? raw(html`
              <section class="page-section">
                <div class="overdue-summary-row card">
                  <span>${overdue.length} 份作業已逾期</span>
                  <button class="text-button" type="button" data-action="view-overdue">查看</button>
                </div>
              </section>
            `)
          : ""}

        ${modules.upcoming && hasUpcomingAssignments
          ? raw(html`
              <section class="page-section" id="upcoming-section">
                <div class="section-heading">
                  <h2>即將到期</h2>
                </div>
                ${renderUpcoming(assignments)}
              </section>
            `)
          : ""}

        ${modules.weekImportant && importantThisWeek.length
          ? raw(html`
              <section class="page-section">
                <div class="section-heading">
                  <h2>本週重要事項</h2>
                  <a class="text-button" href="#/week">查看本週</a>
                </div>
                ${renderAgendaRows(importantThisWeek)}
              </section>
            `)
          : ""}
      </div>
    `,
  );

  bindHome(root, { preclass });
}

function bindHome(root, { preclass = null } = {}) {
  root.querySelectorAll("[data-action='quick-add']").forEach((button) => {
    button.addEventListener("click", () => openQuickAdd());
  });
  root.querySelectorAll("[data-action='add-assignment']").forEach((button) => {
    button.addEventListener("click", () => openAddMenu());
  });
  qs("[data-action='open-command-center']", root)?.addEventListener("click", () => {
    openCommandCenter();
  });
  qs("[data-action='view-overdue']", root)?.addEventListener("click", () => {
    setAssignmentFilter("已逾期");
    navigate("/assignments");
  });
  qs("[data-action='view-all-upcoming']", root)?.addEventListener("click", () =>
    navigate("/assignments"),
  );
  qs("[data-action='view-assignments']", root)?.addEventListener("click", () =>
    navigate("/assignments"),
  );
  qs("[data-action='view-today-plan']", root)?.addEventListener("click", () =>
    navigate("/today-plan"),
  );
  qs("[data-action='view-today-agenda']", root)?.addEventListener("click", () => {
    const today = todayKey();
    updateAgendaRouteState("week", {
      rangeKey: "today",
      reference: today,
      selectedDate: today,
    });
    navigate("/week");
  });
  qs("[data-action='view-school-calendar']", root)?.addEventListener("click", () =>
    navigate("/school-calendar"),
  );
  root.querySelectorAll("[data-home-school-event]").forEach((button) => {
    button.addEventListener("click", () => {
      setSchoolCalendarUi({ filter: "all", searchQuery: "", selectedDate: "" });
      navigate("/school-calendar");
    });
  });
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

  root.querySelectorAll("[data-preclass-carry]").forEach((input) => {
    input.addEventListener("change", async () => {
      if (!preclass) return;
      const previous = !input.checked;
      const service = createPreclassService(flowdayRuntime().repository);
      const result = await runOperation({
        key: `preclass:carry:${preclass.occurrenceThingId}:${input.dataset.preclassCarry}`,
        label: input.checked ? "完成攜帶確認" : "恢復攜帶項目",
        location: `首頁 → 下一堂課 → ${preclass.courseName}`,
        blockedAction: input.checked ? "標記攜帶物品已準備" : "恢復攜帶物品",
        reason: "課前準備狀態目前無法安全寫入本機資料庫",
        recommendation: "原本清單仍安全保留；請稍後再試。",
        execute: () => service.setCarryCompleted({
          itemId: input.dataset.preclassCarry,
          occurrence: preclass.occurrence,
          completed: input.checked,
        }),
      });
      if (!result.ok || result.value?.ok === false) {
        input.checked = previous;
        showToast("攜帶物品狀態未更新，請稍後再試");
        return;
      }
      showToast(input.checked ? "已標記準備完成" : "已恢復攜帶項目");
      renderHome(root);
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
