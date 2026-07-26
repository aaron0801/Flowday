import { showToast } from "../components/feedback.js";
import {
  removeSubtask,
  scheduleTask,
  setNextTask,
  unscheduleTask,
  updateSubtask,
} from "../data/durable-actions.js";
import { runOperation, withPendingButton } from "../diagnostics/operations.js";
import { getAssignment } from "../state.js";
import { isToday, isTomorrow, todayKey, tomorrowKey } from "../utils/date.js";
import { html, qs, raw } from "../utils/dom.js";
import { closeSheet, openConfirm, openSheet } from "./sheet.js";

export function openTaskActions(assignmentId, taskId, onChanged) {
  const assignment = getAssignment(assignmentId);
  const task = assignment?.subtasks.find((item) => item.id === taskId);
  if (!task) return;

  const sheet = openSheet({
    title: "子任務操作",
    body: html`
      <div class="stack">
        <div class="confirm-copy">
          <h3>${task.title}</h3>
          <p>選擇要對這個製作步驟執行的操作。</p>
        </div>
        <button class="button secondary full" type="button" data-task-action="edit">編輯名稱</button>
        <button class="button secondary full" type="button" data-task-action="next">設為下一步</button>
        <button class="button secondary full" type="button" data-task-action="today" ${isToday(task.scheduledDate) ? "disabled" : ""}>加入今天</button>
        <button class="button secondary full" type="button" data-task-action="tomorrow" ${isTomorrow(task.scheduledDate) ? "disabled" : ""}>加入明天</button>
        ${task.scheduledDate
          ? raw(html`<button class="button secondary full" type="button" data-task-action="unschedule">移出目前安排</button>`)
          : ""}
        <button class="button ghost danger-text full" type="button" data-task-action="delete">刪除子任務</button>
      </div>
    `,
  });

  sheet.querySelectorAll("[data-task-action]").forEach((button) => {
    button.addEventListener("click", async () => {
      const action = button.dataset.taskAction;
      if (action === "edit") {
        closeSheet(() => openTaskEdit(assignmentId, taskId, onChanged));
      } else if (action === "next") {
        const result = await withPendingButton(button, "更新中…", () => runOperation({
          key: `task:next:${assignmentId}:${taskId}`,
          label: "設定下一步",
          location: `作業 → ${assignment.title} → 子任務`,
          blockedAction: `將「${task.title}」設為下一步`,
          recommendation: "子任務與原本下一步仍保留；請稍後再試。",
          execute: () => setNextTask(assignmentId, taskId),
        }));
        if (!result.ok) return;
        closeSheet(() => {
          showToast("已更新下一步");
          onChanged?.();
        });
      } else if (action === "today" || action === "tomorrow") {
        const result = await withPendingButton(button, "安排中…", () => runOperation({
          key: `task:schedule:${assignmentId}:${taskId}`,
          label: "安排子任務",
          location: `作業 → ${assignment.title} → 子任務`,
          blockedAction: `安排「${task.title}」`,
          recommendation: "原本安排沒有改變；請稍後再試。",
          execute: () => scheduleTask(
            assignmentId,
            taskId,
            action === "today" ? todayKey() : tomorrowKey(),
          ),
        }));
        if (!result.ok) return;
        closeSheet(() => {
          showToast(action === "today" ? "已加入今天" : "已加入明天");
          onChanged?.();
        });
      } else if (action === "unschedule") {
        const result = await withPendingButton(button, "移除中…", () => runOperation({
          key: `task:unschedule:${assignmentId}:${taskId}`,
          label: "移除子任務安排",
          location: `作業 → ${assignment.title} → 子任務`,
          blockedAction: `移除「${task.title}」的安排`,
          recommendation: "原本安排仍保留；請稍後再試。",
          execute: () => unscheduleTask(assignmentId, taskId),
        }));
        if (!result.ok) return;
        closeSheet(() => {
          showToast("已移出目前安排");
          onChanged?.();
        });
      } else if (action === "delete") {
        closeSheet(() => {
          openConfirm({
            title: `刪除「${task.title}」？`,
            message: "只會刪除這個製作步驟，不會刪除整份作業。",
            confirmLabel: "刪除",
            danger: true,
            onConfirm: async () => {
              const result = await runOperation({
                key: `task:delete:${assignmentId}:${taskId}`,
                label: "刪除子任務",
                location: `作業 → ${assignment.title} → 子任務`,
                blockedAction: `刪除「${task.title}」`,
                reason: "子任務目前無法移到垃圾桶",
                recommendation: "子任務仍完整保留；請稍後再試。",
                execute: () => removeSubtask(assignmentId, taskId),
              });
              if (result.ok) {
                showToast("子任務已刪除");
                onChanged?.();
              }
            },
          });
        });
      }
    });
  });
}

function openTaskEdit(assignmentId, taskId, onChanged) {
  const task = getAssignment(assignmentId)?.subtasks.find((item) => item.id === taskId);
  if (!task) return;
  const sheet = openSheet({
    title: "編輯子任務",
    body: html`
      <form id="task-edit-form" class="form-grid">
        <div class="field">
          <label for="task-edit-title">子任務名稱</label>
          <input id="task-edit-title" name="title" value="${task.title}" autofocus required />
          <span class="field-error" data-task-edit-error></span>
        </div>
      </form>
    `,
    footer: html`
      <button class="button secondary" type="button" data-task-edit-cancel>取消</button>
      <button class="button primary" type="submit" form="task-edit-form">儲存</button>
    `,
  });
  const form = qs("#task-edit-form", sheet);
  qs("[data-task-edit-cancel]", sheet.parentElement).addEventListener("click", () => closeSheet());
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const title = String(new FormData(form).get("title")).trim();
    if (!title) {
      qs("[data-task-edit-error]", form).textContent = "請輸入子任務名稱";
      return;
    }
    const submit = qs("[type='submit']", sheet.parentElement);
    const result = await withPendingButton(submit, "儲存中…", () => runOperation({
      key: `task:update:${assignmentId}:${taskId}`,
      label: "編輯子任務",
      location: "作業 → 子任務 → 編輯",
      blockedAction: `儲存「${task.title}」的修改`,
      recommendation: "輸入內容仍保留在表單中；請稍後再試。",
      execute: () => updateSubtask(assignmentId, taskId, { title }),
    }));
    if (!result.ok) return;
    closeSheet(() => {
      showToast("子任務已更新");
      onChanged?.();
    });
  });
}
