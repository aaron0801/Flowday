import { showToast } from "../components/feedback.js";
import {
  removeSubtask,
  scheduleTask,
  setNextTask,
  unscheduleTask,
  updateSubtask,
} from "../data/durable-actions.js";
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
        await setNextTask(assignmentId, taskId);
        closeSheet(() => {
          showToast("已更新下一步");
          onChanged?.();
        });
      } else if (action === "today" || action === "tomorrow") {
        await scheduleTask(assignmentId, taskId, action === "today" ? todayKey() : tomorrowKey());
        closeSheet(() => {
          showToast(action === "today" ? "已加入今天" : "已加入明天");
          onChanged?.();
        });
      } else if (action === "unschedule") {
        await unscheduleTask(assignmentId, taskId);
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
              await removeSubtask(assignmentId, taskId);
              showToast("子任務已刪除");
              onChanged?.();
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
    await updateSubtask(assignmentId, taskId, { title });
    closeSheet(() => {
      showToast("子任務已更新");
      onChanged?.();
    });
  });
}
