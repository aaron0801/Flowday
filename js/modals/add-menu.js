import { closeSheet, openSheet } from "./sheet.js";
import { openAssignmentForm } from "./assignment-form.js";
import { openCourseForm } from "./course-form.js";
import { openQuickAdd } from "./quick-add.js";
import { navigate } from "../router.js";

export function openAddMenu({ onCourseSaved = null } = {}) {
  const sheet = openSheet({
    title: "新增內容",
    initialFocus: "title",
    body: `
      <div class="add-menu-list">
        <button class="add-menu-row" type="button" data-add-kind="quick">
          <strong>快速新增</strong>
          <span>輸入一句話或貼上老師公告，自動整理作業、考試與提醒</span>
        </button>
        <button class="add-menu-row" type="button" data-add-kind="assignment">
          <strong>手動新增作業</strong>
          <span>只填名稱、課程與截止時間</span>
        </button>
        <button class="add-menu-row" type="button" data-add-kind="course">
          <strong>新增課程</strong>
          <span>建立新的課程分類</span>
        </button>
      </div>
    `,
  });

  sheet.querySelector("[data-add-kind='quick']").addEventListener("click", () => {
    closeSheet(() => openQuickAdd());
  });

  sheet.querySelector("[data-add-kind='assignment']").addEventListener("click", () => {
    closeSheet(() => openAssignmentForm({ onSaved: (id) => navigate(`/assignments/${id}`) }));
  });
  sheet.querySelector("[data-add-kind='course']").addEventListener("click", () => {
    closeSheet(() => openCourseForm({ onSaved: onCourseSaved }));
  });
}
