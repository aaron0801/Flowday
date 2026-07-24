import { showToast } from "../components/feedback.js";
import { getState, rescheduleAssignment } from "../state.js";
import { dateFromOffset, formatDate, getDayDistance } from "../utils/date.js";
import { html, qs, raw } from "../utils/dom.js";
import { closeSheet, openSheet } from "./sheet.js";

export function openRescheduleSheet(onChanged) {
  const overdue = getState().assignments.filter(
    (assignment) => getDayDistance(assignment.dueAt) < 0 && assignment.status !== "已完成",
  );
  const body = overdue.length
    ? html`
        <div class="reschedule-list">
          ${overdue.map(
            (assignment) => raw(html`
              <article class="reschedule-item">
                <div>
                  <strong>${assignment.title}</strong>
                  <p>原截止日 ${formatDate(assignment.dueAt)}</p>
                </div>
                <div class="reschedule-actions">
                  <button class="button secondary" type="button" data-reschedule-id="${assignment.id}" data-offset="1">排到明天</button>
                  <button class="button secondary" type="button" data-reschedule-id="${assignment.id}" data-offset="7">排到下週</button>
                </div>
              </article>
            `),
          )}
        </div>
      `
    : html`<p>目前沒有需要重新安排的逾期作業。</p>`;

  const sheet = openSheet({ title: "重新安排", body });
  sheet.querySelectorAll("[data-reschedule-id]").forEach((button) => {
    button.addEventListener("click", () => {
      const dueAt = dateFromOffset(Number(button.dataset.offset));
      rescheduleAssignment(button.dataset.rescheduleId, dueAt);
      button.closest(".reschedule-item").remove();
      showToast("截止日期已更新");
      onChanged?.();
      if (!qs(".reschedule-item", sheet)) closeSheet();
    });
  });
}
