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
import { reportIssue } from "../diagnostics/diagnostics.js";
import {
  addToToday,
  completeAssignment,
  removeDeliverable,
  reopenAssignment,
  setNextTask,
  toggleDelivery,
  toggleSubtask,
} from "../data/durable-actions.js";
import { closeSheet, openConfirm, openSheet } from "../modals/sheet.js";
import { openAssignmentActions } from "../modals/assignment-actions.js";
import { openTaskActions } from "../modals/task-actions.js";
import { navigate } from "../router.js";
import {
  buildDeliveryShareText,
  generateSubmissionFilename,
  groupDetailsForDisplay,
  pendingDeliverables,
} from "../assignments/delivery-domain.js";
import { attachmentDisplayMeta } from "../assignments/attachment-domain.js";
import { flowdayRuntime } from "../platform/runtime.js";
import {
  selectNextActionableProjectTask,
  selectProjectProgress,
  selectProjectTaskState,
} from "../projects/project-domain.js";
import {
  loadProjectStructure,
  setProjectTaskCompleted,
} from "../projects/project-service.js";
import { getAssignment, getCourse, getState } from "../state.js";
import { formatDateTime, formatLocalDate, isToday, isTomorrow, remainingLabel } from "../utils/date.js";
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

function estimatedTimeLabel(minutes) {
  const value = Number(minutes);
  if (!Number.isFinite(value) || value <= 0) return "";
  const hours = Math.floor(value / 60);
  const remainder = value % 60;
  if (!hours) return `${remainder} 分鐘`;
  return `${hours} 小時${remainder ? ` ${remainder} 分鐘` : ""}`;
}

function assignmentDeliveryMarkup(assignment) {
  const submissionHref = safeExternalUrl(assignment.submissionUrl);
  const group = groupDetailsForDisplay(assignment.groupDetails);
  const sharedLink = group.sharedLinks[0];
  const sharedHref = safeExternalUrl(sharedLink?.url);
  const groupMeeting = group.meetingDate
    ? `${formatLocalDate(group.meetingDate)}${group.meetingTime ? ` ${group.meetingTime}` : ""}`
    : "";
  const hasDeliveryMetadata = Boolean(
    assignment.assignmentType
    || assignment.suggestedStartDate
    || assignment.actualStartDate
    || assignment.estimatedMinutes
    || assignment.submissionPlatform
    || submissionHref
    || assignment.deliverySpecification
    || assignment.filenameRule
    || assignment.penaltyRule
    || assignment.isGroupAssignment,
  );
  return raw(html`
    <section class="page-section assignment-delivery-section">
      <div class="section-heading">
        <h2>交付與繳交</h2>
        <button class="text-button" type="button" data-action="edit-delivery-settings">編輯</button>
      </div>
      ${hasDeliveryMetadata
        ? raw(html`
            <dl class="assignment-delivery-facts card">
              ${assignment.assignmentType ? raw(html`<div><dt>作業類型</dt><dd>${assignment.assignmentType}</dd></div>`) : ""}
              ${assignment.suggestedStartDate ? raw(html`<div><dt>建議開始</dt><dd>${formatLocalDate(assignment.suggestedStartDate)}</dd></div>`) : ""}
              ${assignment.actualStartDate ? raw(html`<div><dt>實際開始</dt><dd>${formatLocalDate(assignment.actualStartDate)}</dd></div>`) : ""}
              ${assignment.estimatedMinutes ? raw(html`<div><dt>預估時間</dt><dd>${estimatedTimeLabel(assignment.estimatedMinutes)}</dd></div>`) : ""}
              ${assignment.submissionPlatform || submissionHref
                ? raw(html`
                    <div>
                      <dt>繳交方式</dt>
                      <dd>
                        ${submissionHref
                          ? raw(html`<a href="${submissionHref}" target="_blank" rel="noopener noreferrer">${assignment.submissionPlatform || "開啟上傳平台"} ${raw(icon("external"))}</a>`)
                          : assignment.submissionPlatform}
                      </dd>
                    </div>
                  `)
                : ""}
              ${assignment.deliverySpecification ? raw(html`<div><dt>交付規格</dt><dd>${assignment.deliverySpecification}</dd></div>`) : ""}
              ${assignment.filenameRule
                ? raw(html`
                    <div>
                      <dt>檔名規則</dt>
                      <dd><code>${assignment.filenameRule}</code></dd>
                    </div>
                  `)
                : ""}
              ${assignment.penaltyRule ? raw(html`<div><dt>扣分規則</dt><dd>${assignment.penaltyRule}</dd></div>`) : ""}
            </dl>
            ${assignment.filenameRule
              ? raw(html`<button class="button secondary full" type="button" data-action="generate-filename">產生並複製檔名</button>`)
              : ""}
          `)
        : raw(html`<p class="section-empty">尚未設定交付規格、上傳平台或檔名規則。</p>`)}
      ${assignment.isGroupAssignment
        ? raw(html`
            <div class="assignment-group-summary card">
              <div class="section-heading compact-heading">
                <h3>${group.teamName || "小組作業"}</h3>
                <span class="status-badge neutral">非即時協作</span>
              </div>
              ${assignment.internalDueDate
                ? raw(html`<p><strong>組內截止</strong><span>${formatLocalDate(assignment.internalDueDate)}${assignment.internalDueTime ? ` ${assignment.internalDueTime}` : ""}</span></p>`)
                : ""}
              ${group.members.length
                ? raw(html`<p><strong>組員</strong><span>${group.members.map((member) => member.name).join("、")}</span></p>`)
                : ""}
              ${group.divisionOfWork ? raw(html`<p><strong>分工</strong><span>${group.divisionOfWork}</span></p>`) : ""}
              ${groupMeeting ? raw(html`<p><strong>下次會議</strong><span>${groupMeeting}</span></p>`) : ""}
              ${sharedHref
                ? raw(html`<a class="assignment-group-link" href="${sharedHref}" target="_blank" rel="noopener noreferrer">${sharedLink.label} ${raw(icon("external"))}</a>`)
                : ""}
              <p class="prototype-note">子任務負責人請在「專案與子任務」中管理；Flowday 不會把這張卡宣稱為即時共同編輯。</p>
              <button class="button secondary full" type="button" data-action="share-group-card">預覽唯讀分享卡</button>
            </div>
          `)
        : ""}
    </section>
  `);
}

function projectSectionMarkup(structure) {
  const progress = selectProjectProgress(structure);
  const taskByStage = new Map(structure.stages.map((stage) => [stage.thing.id, []]));
  const ungrouped = [];
  structure.tasks.forEach((task) => {
    if (taskByStage.has(task.stage_id)) taskByStage.get(task.stage_id).push(task);
    else ungrouped.push(task);
  });
  const groupMarkup = (title, tasks, stage = null) => raw(html`
    <details class="project-stage-disclosure" ${stage?.thing.status === "completed" ? "" : raw("open")}>
      <summary>
        <span>${title}</span>
        <span>${tasks.filter((task) => task.completed).length}/${tasks.length}</span>
      </summary>
      <div class="project-task-list">
        ${tasks.length ? tasks.map((task) => {
          const taskState = selectProjectTaskState(structure, task.id);
          const blocked = !task.completed && taskState.state === "blocked";
          return raw(html`
            <label class="project-task-row ${task.completed ? "is-completed" : ""} ${blocked ? "is-blocked" : ""}">
              <input
                type="checkbox"
                data-project-task-check="${task.id}"
                ${task.completed ? raw("checked") : ""}
                ${blocked ? raw("disabled") : ""}
                aria-label="${task.completed ? "恢復" : "完成"}${task.content}"
              />
              <span>
                <strong>${task.content}</strong>
                <small>${[
                  blocked ? "等待前置任務" : task.completed ? "已完成" : "可開始",
                  task.due_date ? `截止 ${formatLocalDate(task.due_date)}${task.due_time ? ` ${task.due_time}` : ""}` : "",
                  task.estimated_minutes ? `預估 ${task.estimated_minutes} 分鐘` : "",
                  task.assignee ? `負責：${task.assignee}` : "",
                ].filter(Boolean).join("・")}</small>
              </span>
            </label>
          `);
        }) : raw(html`<p class="section-empty">這個階段尚未加入子任務。</p>`)}
      </div>
    </details>
  `);
  return raw(html`
    <section class="page-section project-detail-section">
      <div class="section-heading">
        <h2>專案進度</h2>
        <span class="section-count">${progress.percent == null ? "未設定" : `${progress.percent}%`}</span>
      </div>
      <div class="project-progress-summary card">
        <strong>${progress.completed}/${progress.total} 項完成</strong>
        <span>${progress.estimatedMinutes ? `總預估 ${progress.estimatedMinutes} 分鐘` : "可在專案規劃加入估時"}</span>
      </div>
      <div class="project-stage-list">
        ${structure.stages.map((stage) => groupMarkup(stage.thing.title, taskByStage.get(stage.thing.id), stage))}
        ${ungrouped.length ? groupMarkup("未分階段", ungrouped) : ""}
      </div>
    </section>
  `);
}

function projectStructureFor(assignmentId) {
  const repository = flowdayRuntime()?.repository;
  if (!repository) return null;
  try {
    return loadProjectStructure(repository, assignmentId);
  } catch (error) {
    reportIssue({
      type: "project-structure-invalid",
      title: "專案規劃目前無法顯示",
      location: "作業 → 詳情 → 專案進度",
      blockedAction: "顯示專案階段與下一個可執行任務",
      reason: "專案階段、子任務或依賴關係的資料不一致",
      recommendation: "原作業內容仍保留；請開啟專案規劃檢查依賴關係，或到問題中心查看詳情。",
      severity: "錯誤",
      assignmentId,
      error,
    });
    return null;
  }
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
  const projectStructure = projectStructureFor(assignment.id);
  const projectMode = Boolean(projectStructure && (
    projectStructure.stages.length
    || projectStructure.tasks.some((task) => (
      task.stage_id
      || task.dependency_ids.length
      || task.assignee
      || task.estimated_minutes
      || task.due_date
    ))
  ));
  const projectNextTask = projectMode
    ? selectNextActionableProjectTask(projectStructure)
    : null;
  const legacyNextStep =
    assignment.subtasks.find((task) => task.id === assignment.nextStepId && !task.done) ??
    assignment.subtasks.find((task) => !task.done);
  const nextStep = projectMode
    ? projectNextTask
      ? {
        id: projectNextTask.id,
        title: projectNextTask.content,
        done: projectNextTask.completed,
        scheduledDate: projectNextTask.scheduled_date,
        projectTask: true,
      }
      : null
    : legacyNextStep;
  const projectTasksWaiting = projectMode
    && projectStructure.tasks.some((task) => !task.completed)
    && !projectNextTask;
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

        <button class="completed-assignments-entry project-plan-entry" type="button" data-action="open-project-plan">
          <span>${projectMode ? "管理專案階段與依賴" : "建立專案規劃"}</span>
          <span>${projectMode ? `${projectStructure.stages.length} 階段` : "適合大型作業"}&nbsp; ›</span>
        </button>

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
                    <button class="button secondary" type="button" data-action="${nextStep.projectTask ? "change-project-next" : "change-next"}">${nextStep.projectTask ? "調整計畫" : "更換"}</button>
                    <button class="button ghost" type="button" data-action="add-next-today" ${isToday(nextStep.scheduledDate) ? raw("disabled") : ""}>
                      ${isToday(nextStep.scheduledDate) ? "已加入今天" : "加入今天"}
                    </button>
                  </div>
                </div>
              `)
            : projectTasksWaiting
              ? raw(html`<p class="section-empty">目前子任務仍在等待前置項目，請到專案規劃檢查依賴關係。</p>`)
              : raw(html`<p class="section-empty">所有製作步驟都已完成，可以檢查交付清單。</p>`)}
        </section>

        ${projectMode ? projectSectionMarkup(projectStructure) : raw(html`<section class="page-section">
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
        </section>`)}

        ${assignmentDeliveryMarkup(assignment)}

        <section class="page-section assignment-deliverables-section">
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
          ${assignment.status !== "已完成"
            ? raw(html`
                <button class="button secondary full assignment-complete-button" type="button" data-action="complete-assignment">
                  標記整份作業完成
                </button>
              `)
            : ""}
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
                      if (resource.kind === "attachment") {
                        const content = raw(html`
                          <span class="resource-copy">
                            <strong>${resource.title}</strong>
                            <small>${attachmentDisplayMeta(resource)}</small>
                          </span>
                          ${href ? raw(icon("external")) : ""}
                        `);
                        return href
                          ? raw(html`
                              <a class="attachment-resource" href="${href}" target="_blank" rel="noopener noreferrer">
                                ${content}
                              </a>
                            `)
                          : raw(html`
                              <div class="attachment-resource" aria-label="${resource.title}，${attachmentDisplayMeta(resource)}，僅保存檔案資訊">
                                ${content}
                              </div>
                            `);
                      }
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
  bindDetail(root, assignment, nextStep, projectMode);
}

function bindDetail(root, assignment, nextStep, projectMode) {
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
  qs("[data-action='open-project-plan']", root)?.addEventListener("click", () =>
    navigate(`/assignments/${assignment.id}/project`),
  );
  qs("[data-action='edit-delivery-settings']", root)?.addEventListener("click", () =>
    navigate(`/assignments/${assignment.id}/edit`),
  );
  qs("[data-action='generate-filename']", root)?.addEventListener("click", () =>
    openFilenameGenerator(assignment),
  );
  qs("[data-action='share-group-card']", root)?.addEventListener("click", () =>
    openGroupSharePreview(assignment),
  );
  qs("[data-action='complete-assignment']", root)?.addEventListener("click", () =>
    requestAssignmentCompletion(assignment.id, root),
  );
  qs("[data-action='complete-next']", root)?.addEventListener("click", async () => {
    if (!nextStep) return;
    const result = await operate(
      `task:complete:${assignment.id}:${nextStep.id}`,
      "完成下一步",
      `完成「${nextStep.title}」`,
      () => nextStep.projectTask
        ? setProjectTaskCompleted(flowdayRuntime().repository, {
            projectThingId: assignment.id,
            taskId: nextStep.id,
            completed: true,
          })
        : toggleSubtask(assignment.id, nextStep.id, true),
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
          () => nextStep.projectTask
            ? setProjectTaskCompleted(flowdayRuntime().repository, {
                projectThingId: assignment.id,
                taskId: nextStep.id,
                completed: false,
              })
            : toggleSubtask(assignment.id, nextStep.id, false),
        );
        rerender();
      },
    });
    offerAssignmentCompletion(assignment.id, root);
  });
  qs("[data-action='change-next']", root)?.addEventListener("click", () =>
    openNextStepSheet(assignment.id, rerender),
  );
  qs("[data-action='change-project-next']", root)?.addEventListener("click", () =>
    navigate(`/assignments/${assignment.id}/project`),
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
  if (projectMode) root.querySelectorAll("[data-project-task-check]").forEach((input) => {
    input.addEventListener("change", async () => {
      const result = await operate(
        `project-task:toggle:${assignment.id}:${input.dataset.projectTaskCheck}`,
        input.checked ? "完成專案子任務" : "恢復專案子任務",
        input.checked ? "完成專案子任務" : "恢復專案子任務",
        () => setProjectTaskCompleted(flowdayRuntime().repository, {
          projectThingId: assignment.id,
          taskId: input.dataset.projectTaskCheck,
          completed: input.checked,
        }),
      );
      if (!result.ok || !result.value?.ok) {
        input.checked = !input.checked;
        return;
      }
      rerender();
      showToast(input.checked ? "專案子任務已完成" : "專案子任務已恢復");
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
  return openAssignmentActions({
    assignmentId,
    onChanged: () => {
      const app = qs("#app");
      const current = getAssignment(assignmentId);
      if (app && current) renderAssignmentDetail(app, assignmentId);
      else navigate("/assignments", { replace: true });
    },
  });
}

function offerAssignmentCompletion(assignmentId, root) {
  const assignment = getAssignment(assignmentId);
  if (!assignment || assignment.status === "已完成" || assignment.actualProgress !== 100) return;
  requestAssignmentCompletion(assignmentId, root);
}

function requestAssignmentCompletion(assignmentId, root) {
  const assignment = getAssignment(assignmentId);
  if (!assignment || assignment.status === "已完成") return;
  const incomplete = pendingDeliverables(assignment);
  openConfirm({
    title: incomplete.length
      ? `仍有 ${incomplete.length} 項交付未完成`
      : "將整份作業標記完成？",
    message: incomplete.length
      ? `「${incomplete.slice(0, 3).map((item) => item.title).join("、")}」${incomplete.length > 3 ? "等項目" : ""}尚未備妥。Flowday 只會提示，不會阻止你確認完成「${assignment.title}」。`
      : `「${assignment.title}」會移到已完成作業，之後仍可重新開啟。`,
    confirmLabel: incomplete.length ? "確認仍要完成" : "標記完成",
    cancelLabel: incomplete.length ? "返回檢查" : "稍後再說",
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

function selectForManualCopy(textarea, message = "請長按已選取的文字並選擇複製") {
  textarea.focus();
  textarea.select();
  showToast(message);
}

async function copyPreviewText({ text, textarea, operationKey, label, location }) {
  if (!navigator.clipboard?.writeText) {
    selectForManualCopy(textarea);
    return false;
  }
  const result = await runOperation({
    key: operationKey,
    label,
    location,
    blockedAction: "複製文字",
    reason: "瀏覽器目前不允許 Flowday 寫入剪貼簿",
    recommendation: "文字已保留在畫面；請長按已選取的文字並選擇複製。",
    timeoutMs: 5_000,
    routeSensitive: false,
    execute: () => navigator.clipboard.writeText(text),
  });
  if (!result.ok) {
    selectForManualCopy(textarea, "無法自動複製，已替你選取文字");
    return false;
  }
  showToast("已複製");
  return true;
}

function openFilenameGenerator(assignment) {
  const defaultName = getState().preferences.displayName ?? "";
  const sheet = openSheet({
    title: "產生繳交檔名",
    body: html`
      <p class="prototype-note">依老師的規則在這台裝置產生檔名；學號與姓名不會寫入作業公告或分享內容。</p>
      <div class="form-grid filename-generator-form">
        <label class="field">
          <span class="field-label">學號</span>
          <input data-filename-student-id autocomplete="off" maxlength="40" placeholder="例如：4A0C0001" />
        </label>
        <label class="field">
          <span class="field-label">姓名</span>
          <input data-filename-student-name autocomplete="name" maxlength="60" value="${defaultName}" />
        </label>
        <label class="field">
          <span class="field-label">副檔名（規則未包含時才加入）</span>
          <input data-filename-extension autocomplete="off" maxlength="12" placeholder="例如：pdf" />
        </label>
        <label class="field">
          <span class="field-label">產生結果</span>
          <textarea class="share-preview-text" readonly data-filename-output aria-label="產生的安全檔名"></textarea>
        </label>
      </div>
    `,
    footer: html`
      <button class="button secondary" type="button" data-filename-close>關閉</button>
      <button class="button primary" type="button" data-filename-copy>複製檔名</button>
    `,
  });
  const layer = sheet.parentElement;
  const output = qs("[data-filename-output]", sheet);
  const update = () => {
    output.value = generateSubmissionFilename({
      template: assignment.filenameRule,
      studentId: qs("[data-filename-student-id]", sheet).value,
      studentName: qs("[data-filename-student-name]", sheet).value,
      assignmentTitle: assignment.title,
      extension: qs("[data-filename-extension]", sheet).value,
    });
  };
  sheet.querySelectorAll("input").forEach((input) => input.addEventListener("input", update));
  update();
  qs("[data-filename-close]", layer).addEventListener("click", () => closeSheet());
  qs("[data-filename-copy]", layer).addEventListener("click", () => copyPreviewText({
    text: output.value,
    textarea: output,
    operationKey: `assignment:filename-copy:${assignment.id}`,
    label: "複製繳交檔名",
    location: `作業 → ${assignment.title} → 檔名產生器`,
  }));
}

function openGroupSharePreview(assignment) {
  const shareText = buildDeliveryShareText({
    assignment,
    courseName: getCourse(assignment.courseId)?.name ?? "",
  });
  const canShare = typeof navigator.share === "function";
  const sheet = openSheet({
    title: "唯讀分享卡",
    body: html`
      <p class="prototype-note">只包含作業名稱、截止、交付規格、分工與你明確加入的共用網址；不包含帳號、公告原文、老師資訊或其他作業。</p>
      <textarea class="share-preview-text assignment-group-share-preview" readonly data-group-share-text aria-label="即將分享的小組作業資料">${shareText}</textarea>
    `,
    footer: html`
      <button class="button secondary" type="button" data-group-share-copy>複製文字</button>
      ${canShare ? raw(html`<button class="button primary" type="button" data-group-native-share>開啟分享</button>`) : ""}
    `,
  });
  const layer = sheet.parentElement;
  const textarea = qs("[data-group-share-text]", sheet);
  qs("[data-group-share-copy]", layer).addEventListener("click", () => copyPreviewText({
    text: shareText,
    textarea,
    operationKey: `assignment:group-share-copy:${assignment.id}`,
    label: "複製小組分享卡",
    location: `作業 → ${assignment.title} → 唯讀分享卡`,
  }));
  qs("[data-group-native-share]", layer)?.addEventListener("click", async () => {
    const result = await runOperation({
      key: `assignment:group-share:${assignment.id}`,
      label: "開啟系統分享",
      location: `作業 → ${assignment.title} → 唯讀分享卡`,
      blockedAction: "開啟分享選單",
      reason: "系統分享目前無法使用",
      recommendation: "分享內容仍保留；可改用複製文字。",
      timeoutMs: 10_000,
      routeSensitive: false,
      execute: async () => {
        try {
          await navigator.share({ title: assignment.title, text: shareText });
          return true;
        } catch (error) {
          if (error?.name === "AbortError") return false;
          throw error;
        }
      },
    });
    if (result.ok && result.value) showToast("已交給系統分享");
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
