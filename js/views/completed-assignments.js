import { showToast } from "../components/feedback.js";
import { backHeader, courseStyle } from "../components/ui.js";
import { deleteAssignment, reopenAssignment } from "../data/durable-actions.js";
import { runOperation } from "../diagnostics/operations.js";
import { openConfirm } from "../modals/sheet.js";
import { navigate } from "../router.js";
import { getCourse, selectCompletedAssignments } from "../state.js";
import { formatLocalDate } from "../utils/date.js";
import { html, qs, raw, setHTML } from "../utils/dom.js";

function completionCard(assignment) {
  const course = getCourse(assignment.courseId);
  const onTime = String(assignment.completedAt) <= String(assignment.dueAt);
  return raw(html`
    <article class="completed-assignment-card card" data-completed-id="${assignment.id}">
      <div class="course-line" style="${courseStyle(course)}">
        <span class="course-dot"></span>
        <span>${course?.name ?? "未分類課程"}</span>
      </div>
      <h2>${assignment.title}</h2>
      <div class="completed-assignment-meta">
        <span>完成：${formatLocalDate(assignment.completedAt)}</span>
        <span>原截止：${formatLocalDate(assignment.dueAt)}</span>
        <span class="status-badge ${onTime ? "is-done" : "is-overdue"}">
          ${onTime ? "準時完成" : "逾期完成"}
        </span>
      </div>
      <div class="compact-actions">
        <button class="button primary" type="button" data-completed-view>查看詳情</button>
        <button class="button secondary" type="button" data-completed-reopen>重新開啟</button>
        <button class="button ghost danger-text" type="button" data-completed-delete>移到垃圾桶</button>
      </div>
    </article>
  `);
}

export function renderCompletedAssignments(root) {
  const assignments = selectCompletedAssignments();
  setHTML(root, html`
    <div class="page completed-assignments-page">
      ${backHeader("已完成作業", "/assignments")}
      <div class="toolbar-row completed-page-summary">
        <span class="muted">最近完成優先</span>
        <span class="toolbar-spacer"></span>
        <span class="section-count">${assignments.length} 份</span>
      </div>
      ${assignments.length
        ? raw(html`<div class="stack">${assignments.map(completionCard)}</div>`)
        : raw(html`
            <div class="empty-state card">
              <div class="empty-state-content">
                <h2>還沒有已完成作業</h2>
                <p>只有你明確標記完成的作業會整理到這裡。</p>
                <a class="button primary" href="#/assignments">查看進行中作業</a>
              </div>
            </div>
          `)}
    </div>
  `);
  bindCompleted(root);
}

function bindCompleted(root) {
  root.querySelectorAll("[data-completed-id]").forEach((card) => {
    const assignmentId = card.dataset.completedId;
    qs("[data-completed-view]", card).addEventListener("click", () =>
      navigate(`/assignments/${assignmentId}`),
    );
    qs("[data-completed-reopen]", card).addEventListener("click", () => {
      openConfirm({
        title: "重新開啟這份作業？",
        message: "已完成的製作步驟與交付項目會保留，狀態將依目前內容重新判定。",
        confirmLabel: "重新開啟",
        onConfirm: async () => {
          const result = await runOperation({
            key: `assignment:reopen:${assignmentId}`,
            label: "重新開啟作業",
            location: "作業 → 已完成作業",
            blockedAction: "重新開啟作業",
            recommendation: "作業仍保留在已完成列表；請稍後再試。",
            execute: () => reopenAssignment(assignmentId),
          });
          if (result.ok) {
            renderCompletedAssignments(root);
            showToast("作業已移回進行中列表");
          }
        },
      });
    });
    qs("[data-completed-delete]", card).addEventListener("click", () => {
      openConfirm({
        title: `將「${card.querySelector("h2").textContent}」移到垃圾桶？`,
        message: "作業、子任務與交付清單可以稍後從垃圾桶復原。",
        confirmLabel: "移到垃圾桶",
        danger: true,
        onConfirm: async () => {
          const result = await runOperation({
            key: `assignment:delete:${assignmentId}`,
            label: "刪除已完成作業",
            location: "作業 → 已完成作業",
            blockedAction: "將作業移到垃圾桶",
            recommendation: "作業仍保留在已完成列表；請稍後再試。",
            execute: () => deleteAssignment(assignmentId),
          });
          if (result.ok) {
            renderCompletedAssignments(root);
            showToast("作業已移到垃圾桶");
          }
        },
      });
    });
  });
}
