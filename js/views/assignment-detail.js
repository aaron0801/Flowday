import { showToast } from "../components/feedback.js";
import { icon } from "../components/icons.js";
import {
  backHeader,
  checkMarkup,
  courseStyle,
  missingEntityPage,
  progressMarkup,
  statusClass,
  statusLabel,
} from "../components/ui.js";
import { guardEntity, runOperation } from "../diagnostics/operations.js";
import {
  addToToday,
  completeAssignment,
  deleteAssignment,
  removeDeliverable,
  reopenAssignment,
  setNextTask,
  toggleDelivery,
  toggleSubtask,
} from "../data/durable-actions.js";
import { closeSheet, openConfirm, openSheet } from "../modals/sheet.js";
import { openTaskActions } from "../modals/task-actions.js";
import { navigate } from "../router.js";
import { getAssignment, getCourse } from "../state.js";
import { formatDateTime, isToday, isTomorrow, remainingLabel } from "../utils/date.js";
import { html, qs, raw, safeExternalUrl, setHTML } from "../utils/dom.js";

function listMarkup(items, fallback) {
  if (!items?.length) return raw(html`<p class="section-empty">${fallback}</p>`);
  return raw(html`
    <ul class="plain-list">
      ${items.map((item) => raw(html`<li>${item}</li>`))}
    </ul>
  `);
}

function scheduleLabel(task, assignment) {
  if (task.id === assignment.nextStepId) return "目前下一步";
  if (isToday(task.scheduledDate)) return "已安排在今天";
  if (isTomorrow(task.scheduledDate)) return "已安排在明天";
  return "製作步驟";
}

function assignmentOperation(assignment, key, label, blockedAction, execute) {
  return runOperation({
    key,
    label,
    location: `作業 → ${assignment.title}`,
    blockedAction,
    reason: "作業變更目前無法安全寫入本機資料庫",
    recommendation: "原本資料仍保留；請稍後再試。",
    execute,
  });
}

function taskRowsMarkup(tasks, assignment) {
  return raw(html`
    ${tasks.map((task) => raw(html`
      <div class="task-row ${task.done ? "is-done" : ""}">
        ${checkMarkup({
          checked: task.done,
          label: task.title,
          assignmentId: assignment.id,
          itemId: task.id,
        })}
        <div class="task-copy">
          <strong>${task.title}</strong>
          <span>${scheduleLabel(task, assignment)}</span>
        </div>
        <button class="task-menu-toggle" type="button" data-task-menu="${task.id}" aria-label="開啟 ${task.title} 操作">
          ${raw(icon("more"))}
        </button>
      </div>
    `))}
  `);
}

function deliveryRowsMarkup(items, assignment) {
  return raw(html`
    ${items.map((item) => raw(html`
      <div class="delivery-row ${item.done ? "is-done" : ""}">
        ${checkMarkup({
          checked: item.done,
          label: item.title,
          assignmentId: assignment.id,
          itemId: item.id,
          type: "delivery",
        })}
        <div class="task-copy"><strong>${item.title}</strong></div>
        <button class="task-menu-toggle" type="button" data-delivery-menu="${item.id}" aria-label="開啟 ${item.title} 操作">
          ${raw(icon("more"))}
        </button>
      </div>
    `))}
  `);
}

export function renderAssignmentDetail(root, assignmentId) {
  const assignment = getAssignment(assignmentId);
  if (!guardEntity(assignment, {
    entityType: "作業",
    location: "作業詳情",
    blockedAction: "查看作業內容",
    fallback: "返回作業列表重新選擇；這可能是已刪除作業的舊連結。",
  })) {
    setHTML(root, missingEntityPage({
      title: "找不到作業",
      heading: "這份作業不存在",
      description: "它可能已被刪除，或目前網址已經失效。原有其他作業不受影響。",
      fallback: "/assignments",
      actionLabel: "返回作業列表",
    }));
    return;
  }

  const course = getCourse(assignment.courseId);
  const nextStep =
    assignment.subtasks.find((task) => task.id === assignment.nextStepId && !task.done) ??
    assignment.subtasks.find((task) => !task.done);
  setHTML(
    root,
    html`
      <div class="page assignment-detail-page">
        ${backHeader(
          assignment.title,
          "/assignments",
          raw(html`
            <button class="icon-button" type="button" data-action="assignment-menu" aria-label="作業操作">
              ${raw(icon("more"))}
            </button>
          `),
        )}

        <section class="detail-summary">
          <div class="course-line" style="${courseStyle(course)}">
            <span class="course-dot"></span>
            <span>${course?.name ?? "未分類課程"}</span>
          </div>
          <div class="detail-meta">
            <span class="status-badge ${statusClass(assignment)}">${statusLabel(assignment)}</span>
            <span>${formatDateTime(assignment.dueAt)}</span>
            <span>${remainingLabel(assignment.dueAt, assignment.status)}</span>
          </div>
          <div class="detail-progress">
            ${progressMarkup(assignment.progress)}
            ${assignment.progressLabel
              ? raw(html`<strong>${assignment.progressLabel}</strong>`)
              : ""}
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
                    <button class="button secondary" type="button" data-action="change-next">更換</button>
                    <button class="button ghost" type="button" data-action="add-next-today" ${isToday(nextStep.scheduledDate) ? raw("disabled") : ""}>
                      ${isToday(nextStep.scheduledDate) ? "已加入今天" : "加入今天"}
                    </button>
                  </div>
                </div>
              `)
            : raw(html`<p class="section-empty">所有製作步驟都已完成，可以檢查交付清單。</p>`)}
        </section>

        <section class="page-section">
          <div class="section-heading">
            <h2>製作進度</h2>
            <span class="section-count">${assignment.subtasks.filter((task) => task.done).length}/${assignment.subtasks.length}</span>
          </div>
          ${assignment.subtasks.length
            ? raw(html`
                ${assignment.subtasks.some((task) => !task.done)
                  ? raw(html`
                      <div class="task-list">
                        ${taskRowsMarkup(assignment.subtasks.filter((task) => !task.done), assignment)}
                      </div>
                    `)
                  : raw(html`<p class="section-empty">所有製作步驟都已完成。</p>`)}
                ${assignment.subtasks.some((task) => task.done)
                  ? raw(html`
                      <details class="completed-items-disclosure">
                        <summary>已完成 ${assignment.subtasks.filter((task) => task.done).length} 項</summary>
                        <div class="task-list">
                          ${taskRowsMarkup(assignment.subtasks.filter((task) => task.done), assignment)}
                        </div>
                      </details>
                    `)
                  : ""}
              `)
            : raw(html`<p class="section-empty">尚未建立製作步驟，可從編輯作業加入。</p>`)}
        </section>

        <section class="page-section">
          <div class="section-heading">
            <h2>交付清單</h2>
            <span class="section-count">${assignment.deliverables.filter((item) => item.done).length}/${assignment.deliverables.length}</span>
          </div>
          ${assignment.deliverables.length
            ? raw(html`
                ${assignment.deliverables.some((item) => !item.done)
                  ? raw(html`
                      <div class="delivery-list">
                        ${deliveryRowsMarkup(assignment.deliverables.filter((item) => !item.done), assignment)}
                      </div>
                    `)
                  : raw(html`<p class="section-empty">所有交付項目都已備妥。</p>`)}
                ${assignment.deliverables.some((item) => item.done)
                  ? raw(html`
                      <details class="completed-items-disclosure">
                        <summary>已完成 ${assignment.deliverables.filter((item) => item.done).length} 項</summary>
                        <div class="delivery-list">
                          ${deliveryRowsMarkup(assignment.deliverables.filter((item) => item.done), assignment)}
                        </div>
                      </details>
                    `)
                  : ""}
              `)
            : raw(html`<p class="section-empty">尚未設定交付內容。</p>`)}
        </section>

        <details class="detail-disclosure">
          <summary>老師要求 <span>${assignment.teacherRequirements.length}</span></summary>
          <div class="detail-disclosure-body">${listMarkup(assignment.teacherRequirements, "尚未記錄老師要求。")}</div>
        </details>

        <details class="detail-disclosure">
          <summary>評分重點 <span>${assignment.gradingCriteria.length}</span></summary>
          <div class="detail-disclosure-body">${listMarkup(assignment.gradingCriteria, "尚未記錄評分重點。")}</div>
        </details>

        <details class="detail-disclosure">
          <summary>資源與備註</summary>
          <div class="detail-disclosure-body stack">
            ${assignment.resources.length
              ? raw(html`
                  <div class="resource-list">
                    ${assignment.resources.map((resource) => {
                      const href = safeExternalUrl(resource.url);
                      return href
                        ? raw(html`
                            <a href="${href}" target="_blank" rel="noopener noreferrer">
                              <span>${resource.title}</span>
                              ${raw(icon("external"))}
                            </a>
                          `)
                        : "";
                    })}
                  </div>
                `)
              : raw(html`<p class="section-empty">尚未加入資源連結。</p>`)}
            <p>${assignment.notes || "尚未加入備註。"}</p>
          </div>
        </details>

        ${assignment.originalAnnouncement
          ? raw(html`
              <details class="detail-disclosure original-announcement">
                <summary>原始公告 <span>${assignment.parserVersion ? `Parser ${assignment.parserVersion}` : ""}</span></summary>
                <div class="detail-disclosure-body stack">
                  <blockquote class="source-quote">${assignment.originalAnnouncement}</blockquote>
                  ${assignment.parserWarnings?.length
                    ? raw(html`
                        <div class="parser-warning-list">
                          ${assignment.parserWarnings.map((warning) => raw(html`<p>${warning.message ?? warning}</p>`))}
                        </div>
                      `)
                    : ""}
                </div>
              </details>
            `)
          : ""}
      </div>
    `,
  );
  bindDetail(root, assignment, nextStep);
}

function bindDetail(root, assignment, nextStep) {
  const rerender = () => renderAssignmentDetail(root, assignment.id);
  const operate = (key, label, blockedAction, execute) => runOperation({
    key,
    label,
    location: `作業 → ${assignment.title}`,
    blockedAction,
    reason: "作業變更目前無法安全寫入本機資料庫",
    recommendation: "原本資料仍保留；請稍後再試。",
    execute,
  });
  qs("[data-action='assignment-menu']", root).addEventListener("click", () =>
    openAssignmentMenu(assignment.id),
  );
  qs("[data-action='complete-next']", root)?.addEventListener("click", async () => {
    if (!nextStep) return;
    const result = await operate(
      `task:complete:${assignment.id}:${nextStep.id}`,
      "完成下一步",
      `完成「${nextStep.title}」`,
      () => toggleSubtask(assignment.id, nextStep.id, true),
    );
    if (!result.ok) return;
    rerender();
    showToast("下一步已完成", {
      actionLabel: "復原",
      onAction: async () => {
        await operate(
          `task:undo:${assignment.id}:${nextStep.id}`,
          "復原下一步",
          `復原「${nextStep.title}」`,
          () => toggleSubtask(assignment.id, nextStep.id, false),
        );
        rerender();
      },
    });
    offerAssignmentCompletion(assignment.id, root);
  });
  qs("[data-action='change-next']", root)?.addEventListener("click", () =>
    openNextStepSheet(assignment.id, rerender),
  );
  qs("[data-action='add-next-today']", root)?.addEventListener("click", async () => {
    if (!nextStep) return;
    const result = await operate(
      `task:today:${assignment.id}:${nextStep.id}`,
      "加入今天",
      `將「${nextStep.title}」加入今天`,
      () => addToToday(assignment.id, nextStep.id),
    );
    if (!result.ok) return;
    rerender();
    showToast("已加入今天");
  });
  root.querySelectorAll("[data-check-type='subtask']").forEach((input) => {
    input.addEventListener("change", async () => {
      const result = await operate(
        `task:toggle:${assignment.id}:${input.dataset.itemId}`,
        input.checked ? "完成子任務" : "恢復子任務",
        input.checked ? "完成子任務" : "恢復子任務",
        () => toggleSubtask(assignment.id, input.dataset.itemId, input.checked),
      );
      if (!result.ok) {
        input.checked = !input.checked;
        return;
      }
      rerender();
      showToast(input.checked ? "子任務已完成" : "子任務已恢復");
      if (input.checked) offerAssignmentCompletion(assignment.id, root);
    });
  });
  root.querySelectorAll("[data-check-type='delivery']").forEach((input) => {
    input.addEventListener("change", async () => {
      const result = await operate(
        `delivery:toggle:${assignment.id}:${input.dataset.itemId}`,
        input.checked ? "完成交付項目" : "恢復交付項目",
        input.checked ? "標記交付項目已準備" : "恢復交付項目",
        () => toggleDelivery(assignment.id, input.dataset.itemId, input.checked),
      );
      if (!result.ok) {
        input.checked = !input.checked;
        return;
      }
      rerender();
      showToast(input.checked ? "交付項目已備妥" : "交付項目已恢復");
      if (input.checked) offerAssignmentCompletion(assignment.id, root);
    });
  });
  root.querySelectorAll("[data-task-menu]").forEach((button) => {
    button.addEventListener("click", () =>
      openTaskActions(assignment.id, button.dataset.taskMenu, rerender),
    );
  });
  root.querySelectorAll("[data-delivery-menu]").forEach((button) => {
    button.addEventListener("click", () =>
      openDeliveryActions(assignment.id, button.dataset.deliveryMenu, rerender),
    );
  });
}

function openAssignmentMenu(assignmentId) {
  const assignment = getAssignment(assignmentId);
  if (!assignment) return;
  const sheet = openSheet({
    title: "作業操作",
    body: html`
      <div class="option-list">
        <button class="option-row" type="button" data-assignment-action="edit">編輯作業</button>
        <button class="option-row" type="button" data-assignment-action="${assignment.status === "已完成" ? "reopen" : "complete"}">
          ${assignment.status === "已完成" ? "重新開啟" : "標記完成"}
        </button>
        <button class="option-row danger-text" type="button" data-assignment-action="delete">刪除作業</button>
      </div>
    `,
  });
  sheet.querySelectorAll("[data-assignment-action]").forEach((button) => {
    button.addEventListener("click", () => {
      const action = button.dataset.assignmentAction;
      if (action === "edit") {
        closeSheet(() => navigate(`/assignments/${assignmentId}/edit`));
      } else if (action === "complete") {
        closeSheet(() => {
          openConfirm({
            title: `將「${assignment.title}」標記完成？`,
            message: "作業會移到已完成作業；製作步驟與交付項目會保留。",
            confirmLabel: "標記完成",
            onConfirm: async () => {
              const result = await assignmentOperation(
                assignment,
                `assignment:complete:${assignmentId}`,
                "標記作業完成",
                "將整份作業標記完成",
                () => completeAssignment(assignmentId),
              );
              if (!result.ok) return;
              renderAssignmentDetail(qs("#app"), assignmentId);
              showToast("作業已移到已完成作業", {
                actionLabel: "復原",
                onAction: async () => {
                  await assignmentOperation(
                    assignment,
                    `assignment:reopen:${assignmentId}`,
                    "重新開啟作業",
                    "復原完成狀態",
                    () => reopenAssignment(assignmentId),
                  );
                  renderAssignmentDetail(qs("#app"), assignmentId);
                },
              });
            },
          });
        });
      } else if (action === "reopen") {
        closeSheet(async () => {
          const result = await assignmentOperation(
            assignment,
            `assignment:reopen:${assignmentId}`,
            "重新開啟作業",
            "重新開啟作業",
            () => reopenAssignment(assignmentId),
          );
          if (!result.ok) return;
          renderAssignmentDetail(qs("#app"), assignmentId);
          showToast("作業已重新開啟");
        });
      } else if (action === "delete") {
        closeSheet(() => confirmDeleteAssignment(assignment));
      }
    });
  });
}

function offerAssignmentCompletion(assignmentId, root) {
  const assignment = getAssignment(assignmentId);
  if (!assignment || assignment.status === "已完成" || assignment.actualProgress !== 100) return;
  openConfirm({
    title: "所有項目都已完成",
    message: `要將「${assignment.title}」標記為已完成嗎？`,
    confirmLabel: "標記完成",
    cancelLabel: "稍後再說",
    onConfirm: async () => {
      const result = await assignmentOperation(
        assignment,
        `assignment:complete:${assignmentId}`,
        "標記作業完成",
        "將整份作業標記完成",
        () => completeAssignment(assignmentId),
      );
      if (!result.ok) return;
      renderAssignmentDetail(root, assignmentId);
      showToast("作業已移到已完成作業", {
        actionLabel: "復原",
        onAction: async () => {
          await assignmentOperation(
            assignment,
            `assignment:reopen:${assignmentId}`,
            "重新開啟作業",
            "復原完成狀態",
            () => reopenAssignment(assignmentId),
          );
          renderAssignmentDetail(root, assignmentId);
        },
      });
    },
  });
}

function confirmDeleteAssignment(assignment) {
  openConfirm({
    title: `刪除「${assignment.title}」？`,
    message: "這份作業的子任務與交付項目也會一併刪除。",
    confirmLabel: "刪除作業",
    danger: true,
    onConfirm: async () => {
      const result = await assignmentOperation(
        assignment,
        `assignment:delete:${assignment.id}`,
        "刪除作業",
        "將作業移到垃圾桶",
        () => deleteAssignment(assignment.id),
      );
      if (result.ok) {
        navigate("/assignments", { replace: true });
        showToast("作業已移到垃圾桶");
      }
    },
  });
}

function openDeliveryActions(assignmentId, deliveryId, onChanged) {
  const assignment = getAssignment(assignmentId);
  const delivery = assignment?.deliverables.find((item) => item.id === deliveryId);
  if (!delivery) return;
  const sheet = openSheet({
    title: "交付項目操作",
    body: html`
      <div class="confirm-copy">
        <h3>${delivery.title}</h3>
        <p>刪除入口不依賴滑動手勢。</p>
      </div>
      <button class="button ghost danger-text full" type="button" data-delete-delivery>刪除交付項目</button>
    `,
  });
  qs("[data-delete-delivery]", sheet).addEventListener("click", () => {
    closeSheet(() => {
      openConfirm({
        title: `刪除「${delivery.title}」？`,
        message: "只會刪除這個交付項目。",
        confirmLabel: "刪除",
        danger: true,
        onConfirm: async () => {
          const result = await assignmentOperation(
            assignment,
            `delivery:delete:${assignmentId}:${deliveryId}`,
            "刪除交付項目",
            `刪除「${delivery.title}」`,
            () => removeDeliverable(assignmentId, deliveryId),
          );
          if (result.ok) {
            onChanged();
            showToast("交付項目已刪除");
          }
        },
      });
    });
  });
}

function openNextStepSheet(assignmentId, onChanged) {
  const assignment = getAssignment(assignmentId);
  const candidates = assignment.subtasks.filter((task) => !task.done);
  const sheet = openSheet({
    title: "更換下一步",
    body: candidates.length
      ? html`
          <div class="option-list">
            ${candidates.map((task) => raw(html`
              <button class="option-row" type="button" data-next-step="${task.id}">${task.title}</button>
            `))}
          </div>
        `
      : html`<p>目前沒有未完成的製作步驟。</p>`,
  });
  sheet.querySelectorAll("[data-next-step]").forEach((button) => {
    button.addEventListener("click", async () => {
      const result = await assignmentOperation(
        assignment,
        `task:next:${assignmentId}:${button.dataset.nextStep}`,
        "更新下一步",
        "設定下一步",
        () => setNextTask(assignmentId, button.dataset.nextStep),
      );
      if (!result.ok) return;
      closeSheet(() => {
        onChanged();
        showToast("已更新下一步");
      });
    });
  });
}
