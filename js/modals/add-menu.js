import { navigate } from "../router.js";
import { updateUi } from "../state.js";
import { closeSheet, openSheet } from "./sheet.js";
import { openAssignmentForm } from "./assignment-form.js";
import { openCourseForm } from "./course-form.js";
import { openQuickAdd } from "./quick-add.js";

export function openAddMenu({ onCourseSaved = null } = {}) {
  const sheet = openSheet({
    title: "新增內容",
    initialFocus: "title",
    body: `
      <div class="add-menu-list">
        <button class="add-menu-row" type="button" data-add-kind="quick">
          <strong>快速新增</strong>
          <span>用一句話建立作業、考試或提醒</span>
        </button>
        <button class="add-menu-row" type="button" data-add-kind="paste">
          <strong>快速貼上作業</strong>
          <span>貼上老師公告，再逐欄確認</span>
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

  sheet.querySelector("[data-add-kind='paste']").addEventListener("click", () => {
    const returnTo = window.location.hash.replace(/^#/, "") || "/";
    closeSheet(() => {
      updateUi("quickPaste", {
        sourceText: "",
        parsed: null,
        stage: "input",
        returnTo,
        preselectedCourseId: "",
      });
      navigate("/quick-paste");
    });
  });
  sheet.querySelector("[data-add-kind='assignment']").addEventListener("click", () => {
    closeSheet(() => openAssignmentForm({ onSaved: (id) => navigate(`/assignments/${id}`) }));
  });
  sheet.querySelector("[data-add-kind='course']").addEventListener("click", () => {
    closeSheet(() => openCourseForm({ onSaved: onCourseSaved }));
  });
}
