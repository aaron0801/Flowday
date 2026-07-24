import { icon } from "../components/icons.js";
import { courseStyle, emptyState, pageHeader } from "../components/ui.js";
import { openAddMenu } from "../modals/add-menu.js";
import { openAssignmentForm } from "../modals/assignment-form.js";
import { openCourseForm } from "../modals/course-form.js";
import { closeSheet, openSheet } from "../modals/sheet.js";
import { navigate } from "../router.js";
import {
  getState,
  selectSortedCourses,
  toggleCoursePin,
  updatePreferences,
  updateUi,
} from "../state.js";
import { dueLabel } from "../utils/date.js";
import { html, qs, raw, setHTML } from "../utils/dom.js";

export function renderCourses(root) {
  const { courses, preferences } = getState();
  const sortedCourses = selectSortedCourses(preferences.courseSort);
  setHTML(
    root,
    html`
      <div class="page courses-page">
        ${pageHeader({
          title: "課程",
          action: raw(html`
            <button class="icon-button primary" type="button" data-action="add-menu" aria-label="新增內容">
              ${raw(icon("plus"))}
            </button>
          `),
        })}

        ${courses.length
          ? raw(html`
              <div class="toolbar-row course-list-toolbar">
                <span class="muted">${courses.length} 門課程</span>
                <span class="toolbar-spacer"></span>
                <button class="sort-button" type="button" data-action="sort-courses">
                  ${preferences.courseSort}
                  <span aria-hidden="true">⌄</span>
                </button>
              </div>
              <div class="course-grid stack">
                ${sortedCourses.map((course) => {
                  const active = course.metrics.assignments;
                  const nearest = [...active].sort((a, b) => a.dueAt.localeCompare(b.dueAt))[0];
                  return raw(html`
                    <article
                      class="course-card"
                      style="${courseStyle(course)}"
                      tabindex="0"
                      role="link"
                      data-course-id="${course.id}"
                      aria-label="查看 ${course.name}"
                    >
                      <span class="course-accent"></span>
                      <div class="course-card-body">
                        <div class="course-card-head">
                          <div>
                            <h3>${course.name}</h3>
                            <p>${course.teacher}</p>
                          </div>
                          <button
                            class="course-pin-button ${course.pinned ? "is-pinned" : ""}"
                            type="button"
                            data-pin-course="${course.id}"
                            aria-pressed="${course.pinned}"
                            aria-label="${course.pinned ? "取消置頂" : "置頂"} ${course.name}"
                          >${course.pinned ? "已置頂" : "置頂"}</button>
                        </div>
                        <p class="course-card-summary">
                          ${nearest
                            ? `${active.length} 份未完成 · 最近：${nearest.title} · ${dueLabel(nearest.dueAt, nearest.status)}`
                            : "目前沒有未完成作業"}
                        </p>
                      </div>
                    </article>
                  `);
                })}
              </div>
            `)
          : emptyState({
              title: "建立你的第一門課程",
              description: "課程可以幫助你整理作業、截止日期與進度。",
              actionLabel: "新增課程",
              action: "add-course",
              iconName: "courses",
            })}
      </div>
    `,
  );
  bindCourses(root);
}

function bindCourses(root) {
  qs("[data-action='add-menu']", root)?.addEventListener("click", () =>
    openAddMenu({
      onCourseSaved: (courseId) => {
        renderCourses(root);
        openCourseCreatedActions(courseId, root);
      },
    }),
  );
  qs("[data-action='add-course']", root)?.addEventListener("click", () =>
    openCourseForm({
      onSaved: (courseId) => {
        renderCourses(root);
        openCourseCreatedActions(courseId, root);
      },
    }),
  );
  qs("[data-action='sort-courses']", root)?.addEventListener("click", () => openCourseSort(root));
  root.querySelectorAll("[data-pin-course]").forEach((button) => {
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      toggleCoursePin(button.dataset.pinCourse);
      renderCourses(root);
    });
  });
  root.querySelectorAll("[data-course-id]").forEach((card) => {
    const open = () => navigate(`/courses/${card.dataset.courseId}`);
    card.addEventListener("click", open);
    card.addEventListener("keydown", (event) => {
      if (event.target.closest("button")) return;
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        open();
      }
    });
  });
}

function openCourseSort(root) {
  const options = [
    "最需要處理",
    "最近到期",
    "未完成最多",
    "高優先度最多",
    "進度最落後",
    "課程名稱",
  ];
  const current = getState().preferences.courseSort;
  const sheet = openSheet({
    title: "課程排序",
    body: html`
      <div class="option-list" role="listbox" aria-label="課程排序">
        ${options.map((option) => raw(html`
          <button class="option-row" type="button" data-course-sort="${option}" aria-selected="${option === current}">
            <span>${option}</span>
            <span class="option-check">${option === current ? "✓" : ""}</span>
          </button>
        `))}
      </div>
    `,
  });
  sheet.querySelectorAll("[data-course-sort]").forEach((button) => {
    button.addEventListener("click", () => {
      updatePreferences({ courseSort: button.dataset.courseSort });
      closeSheet(() => renderCourses(root));
    });
  });
}

function openCourseCreatedActions(courseId, root) {
  if (!courseId) return;
  const course = getState().courses.find((item) => item.id === courseId);
  if (!course) return;
  const sheet = openSheet({
    title: "課程已建立",
    body: html`
      <div class="confirm-copy">
        <h3>${course.name}</h3>
        <p>要現在加入第一份作業嗎？</p>
      </div>
      <div class="add-menu-list">
        <button class="add-menu-row" type="button" data-course-created-action="paste">
          <strong>快速貼上作業</strong>
          <span>預先選取這門課程</span>
        </button>
        <button class="add-menu-row" type="button" data-course-created-action="manual">
          <strong>手動新增作業</strong>
          <span>快速填寫基本資料</span>
        </button>
      </div>
    `,
    footer: html`<button class="button secondary full" type="button" data-course-created-done>完成</button>`,
  });
  qs("[data-course-created-action='paste']", sheet).addEventListener("click", () => {
    closeSheet(() => {
      updateUi("quickPaste", {
        sourceText: "",
        parsed: null,
        stage: "input",
        returnTo: `/courses/${courseId}`,
        preselectedCourseId: courseId,
      });
      navigate("/quick-paste");
    });
  });
  qs("[data-course-created-action='manual']", sheet).addEventListener("click", () => {
    closeSheet(() =>
      openAssignmentForm({
        preselectedCourseId: courseId,
        onSaved: (assignmentId) => navigate(`/assignments/${assignmentId}`),
      }),
    );
  });
  qs("[data-course-created-done]", sheet.parentElement).addEventListener("click", () =>
    closeSheet(() => renderCourses(root)),
  );
}
