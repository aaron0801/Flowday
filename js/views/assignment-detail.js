import { showToast } from "../components/feedback.js";
import { icon } from "../components/icons.js";
import {
  backHeader,
  checkMarkup,
  courseStyle,
  progressMarkup,
  statusClass,
  statusLabel,
} from "../components/ui.js";
import { openAssignmentForm } from "../modals/assignment-form.js";
import { closeSheet, openSheet } from "../modals/sheet.js";
import { openTaskActions } from "../modals/task-actions.js";
import {
  addToToday,
  getAssignment,
  getCourse,
  setNextStep,
  toggleDelivery,
  toggleSubtask,
} from "../state.js";
import { formatDateTime, remainingLabel } from "../utils/date.js";
import { html, qs, raw, setHTML } from "../utils/dom.js";

function listMarkup(items, fallback) {
  if (!items?.length) return raw(html`<div class="card note-card"><p>${fallback}</p></div>`);
  return raw(html`
    <ul class="plain-list">
      ${items.map((item) => raw(html`<li>${item}</li>`))}
    </ul>
  `);
}

export function renderAssignmentDetail(root, assignmentId) {
  const assignment = getAssignment(assignmentId);
  if (!assignment) {
    setHTML(
      root,
      html`
        <div class="page">
          ${backHeader("找不到作業", "/assignments")}
          <div class="card empty-state">
            <div class="empty-state-content">
              <h2>這份作業不存在</h2>
              <p>它可能已被清除，或網址已經失效。</p>
              <a class="button primary" href="#/assignments">返回作業列表</a>
            </div>
          </div>
        </div>
      `,
    );
    return;
  }

  const course = getCourse(assignment.courseId);
  const nextStep = assignment.subtasks.find((task) => task.id === assignment.nextStepId && !task.done)
    ?? assignment.subtasks.find((task) => !task.done);
  setHTML(
    root,
    html`
      <div class="page assignment-detail-page">
        ${backHeader(
          assignment.title,
          "/assignments",
          raw(html`
            <button class="text-button" type="button" data-action="edit-assignment">編輯</button>
          `),
        )}

        <section class="detail-hero card">
          <div class="course-line" style="${courseStyle(course)}">
            <span class="course-dot"></span>
            <span>${course?.name ?? "未分類課程"}</span>
          </div>
          <h1>${assignment.title}</h1>
          <div class="detail-meta">
            <span class="status-badge ${statusClass(assignment)}">${statusLabel(assignment)}</span>
            <span class="priority-badge ${assignment.priority === "高" ? "is-high" : ""}">${assignment.priority}優先度</span>
            <span class="tag">${remainingLabel(assignment.dueAt, assignment.status)}</span>
          </div>
          <p class="tabular">截止 ${formatDateTime(assignment.dueAt)}</p>
          <div class="detail-progress">
            ${progressMarkup(assignment.progress)}
            <strong>${assignment.progress}%</strong>
          </div>
        </section>

        <section class="page-section">
          <div class="section-heading"><h2>下一步</h2></div>
          ${nextStep
            ? raw(html`
                <div class="next-step-card card">
                  <div>
                    <span class="next-step-label">現在先做這件事</span>
                    <strong>${nextStep.title}</strong>
                  </div>
                  <div class="compact-actions">
                    <button class="button primary" type="button" data-action="complete-next">完成</button>
                    <button class="button secondary" type="button" data-action="change-next">更換下一步</button>
                    <button class="button ghost" type="button" data-action="add-next-today" ${nextStep.today ? raw("disabled") : ""}>
                      ${nextStep.today ? "已加入今天" : "加入今天"}
                    </button>
                  </div>
                </div>
              `)
            : raw(html`
                <div class="card note-card">
                  <p>所有製作步驟都已完成。你可以檢查交付清單後準備繳交。</p>
                </div>
              `)}
        </section>

        <section class="page-section">
          <div class="section-heading">
            <h2>製作進度</h2>
            <span class="section-count">${assignment.subtasks.filter((task) => task.done).length}/${assignment.subtasks.length}</span>
          </div>
          ${assignment.subtasks.length
            ? raw(html`
                <div class="task-list">
                  ${assignment.subtasks.map((task) => raw(html`
                    <div class="task-row ${task.done ? "is-done" : ""}">
                      ${checkMarkup({
                        checked: task.done,
                        label: task.title,
                        assignmentId: assignment.id,
                        itemId: task.id,
                      })}
                      <div class="task-copy">
                        <strong>${task.title}</strong>
                        <span>${task.id === assignment.nextStepId ? "目前下一步" : task.today ? "已安排在今天" : "製作步驟"}</span>
                      </div>
                      <button class="task-menu-toggle" type="button" data-task-menu="${task.id}" aria-label="開啟 ${task.title} 操作">
                        ${raw(icon("more"))}
                      </button>
                    </div>
                  `))}
                </div>
              `)
            : raw(html`<div class="card note-card"><p>尚未建立製作步驟，可從編輯作業加入。</p></div>`)}
        </section>

        <section class="page-section">
          <div class="section-heading">
            <h2>交付清單</h2>
            <span class="section-count">${assignment.deliverables.filter((item) => item.done).length}/${assignment.deliverables.length}</span>
          </div>
          ${assignment.deliverables.length
            ? raw(html`
                <div class="delivery-list">
                  ${assignment.deliverables.map((item) => raw(html`
                    <div class="delivery-row ${item.done ? "is-done" : ""}">
                      ${checkMarkup({
                        checked: item.done,
                        label: item.title,
                        assignmentId: assignment.id,
                        itemId: item.id,
                        type: "delivery",
                      })}
                      <div class="task-copy"><strong>${item.title}</strong></div>
                    </div>
                  `))}
                </div>
              `)
            : raw(html`<div class="card note-card"><p>尚未設定交付內容。</p></div>`)}
        </section>

        <section class="page-section">
          <div class="section-heading"><h2>老師要求</h2></div>
          ${listMarkup(assignment.teacherRequirements, "尚未記錄老師要求。")}
        </section>

        <section class="page-section">
          <div class="section-heading"><h2>評分重點</h2></div>
          ${listMarkup(assignment.gradingCriteria, "尚未記錄評分重點。")}
        </section>

        <section class="page-section">
          <div class="section-heading"><h2>資源</h2></div>
          ${assignment.resources.length
            ? raw(html`
                <div class="resource-list">
                  ${assignment.resources.map((resource) => raw(html`
                    <a href="${resource.url}" target="_blank" rel="noopener noreferrer">
                      <span>${resource.title}</span>
                      ${raw(icon("external"))}
                    </a>
                  `))}
                </div>
              `)
            : raw(html`<div class="card note-card"><p>尚未加入資源連結。</p></div>`)}
        </section>

        <section class="page-section">
          <div class="section-heading"><h2>備註</h2></div>
          <div class="note-card card"><p>${assignment.notes || "尚未加入備註。"}</p></div>
        </section>
      </div>
    `,
  );
  bindDetail(root, assignment, nextStep);
}

function bindDetail(root, assignment, nextStep) {
  const rerender = () => renderAssignmentDetail(root, assignment.id);
  qs("[data-action='edit-assignment']", root)?.addEventListener("click", () =>
    openAssignmentForm({ assignmentId: assignment.id, onSaved: rerender }),
  );
  qs("[data-action='complete-next']", root)?.addEventListener("click", () => {
    if (!nextStep) return;
    toggleSubtask(assignment.id, nextStep.id, true);
    rerender();
    showToast("下一步已完成", {
      actionLabel: "復原",
      onAction: () => {
        toggleSubtask(assignment.id, nextStep.id, false);
        rerender();
      },
    });
  });
  qs("[data-action='change-next']", root)?.addEventListener("click", () => openNextStepSheet(assignment.id, rerender));
  qs("[data-action='add-next-today']", root)?.addEventListener("click", () => {
    if (!nextStep) return;
    addToToday(assignment.id, nextStep.id);
    rerender();
    showToast("已加入今天");
  });
  root.querySelectorAll("[data-check-type='subtask']").forEach((input) => {
    input.addEventListener("change", () => {
      toggleSubtask(assignment.id, input.dataset.itemId, input.checked);
      rerender();
      showToast(input.checked ? "子任務已完成" : "子任務已恢復");
    });
  });
  root.querySelectorAll("[data-check-type='delivery']").forEach((input) => {
    input.addEventListener("change", () => {
      toggleDelivery(assignment.id, input.dataset.itemId);
      rerender();
      showToast(input.checked ? "交付項目已備妥" : "交付項目已恢復");
    });
  });
  root.querySelectorAll("[data-task-menu]").forEach((button) => {
    button.addEventListener("click", () => openTaskActions(assignment.id, button.dataset.taskMenu, rerender));
  });
}

function openNextStepSheet(assignmentId, onChanged) {
  const assignment = getAssignment(assignmentId);
  const candidates = assignment.subtasks.filter((task) => !task.done);
  const sheet = openSheet({
    title: "更換下一步",
    body: candidates.length
      ? html`
          <div class="stack">
            ${candidates.map((task) => raw(html`
              <button class="button secondary full" type="button" data-next-step="${task.id}">${task.title}</button>
            `))}
          </div>
        `
      : html`<p>目前沒有未完成的製作步驟。</p>`,
  });
  sheet.querySelectorAll("[data-next-step]").forEach((button) => {
    button.addEventListener("click", () => {
      setNextStep(assignmentId, button.dataset.nextStep);
      closeSheet();
      onChanged();
      showToast("已更新下一步");
    });
  });
}
