import { showToast } from "../components/feedback.js";
import { getAssignment, addToToday, removeSubtask, setNextStep, updateSubtask } from "../state.js";
import { html, qs } from "../utils/dom.js";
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
        <button class="button secondary full" type="button" data-task-action="today">加入今天</button>
        <button class="button ghost danger-text full" type="button" data-task-action="delete">刪除子任務</button>
      </div>
    `,
  });

  sheet.querySelectorAll("[data-task-action]").forEach((button) => {
    button.addEventListener("click", () => {
      const action = button.dataset.taskAction;
      if (action === "edit") {
        openTaskEdit(assignmentId, taskId, onChanged);
      } else if (action === "next") {
        setNextStep(assignmentId, taskId);
        closeSheet();
        showToast("已更新下一步");
        onChanged?.();
      } else if (action === "today") {
        addToToday(assignmentId, taskId);
        closeSheet();
        showToast("已加入今天");
        onChanged?.();
      } else if (action === "delete") {
        openConfirm({
          title: "刪除這個子任務？",
          message: "只會刪除這個製作步驟，不會刪除整份作業。",
          confirmLabel: "刪除",
          danger: true,
          onConfirm: () => {
            removeSubtask(assignmentId, taskId);
            showToast("子任務已刪除");
            onChanged?.();
          },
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
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const title = new FormData(form).get("title").trim();
    if (!title) {
      qs("[data-task-edit-error]", form).textContent = "請輸入子任務名稱";
      return;
    }
    updateSubtask(assignmentId, taskId, { title });
    closeSheet();
    showToast("子任務已更新");
    onChanged?.();
  });
}
