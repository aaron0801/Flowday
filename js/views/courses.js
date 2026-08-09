import { icon } from "../components/icons.js";
import { courseStyle, emptyState, pageHeader } from "../components/ui.js";
import { openAddMenu } from "../modals/add-menu.js";
import { openAssignmentForm } from "../modals/assignment-form.js";
import { openCourseForm } from "../modals/course-form.js";
import { closeSheet, openSheet } from "../modals/sheet.js";
import { navigate } from "../router.js";
import { runOperation } from "../diagnostics/operations.js";
import {
  setCourseViewMode,
  toggleCoursePin,
  updatePreferences,
} from "../data/durable-actions.js";
import {
  getState,
  selectSortedCourses,
  updateUi,
} from "../state.js";
import { html, qs, raw, setHTML } from "../utils/dom.js";
import { captureVisibleAnchor, restoreVisibleAnchor } from "../utils/view-mode.js";

function courseCardMarkup(course, viewMode) {
  const countLabel = course.metrics.assignments.length
    ? `${course.metrics.assignments.length} 份未完成`
    : "沒有未完成作業";
  const riskLabel =
    course.riskSummary !== countLabel
    && course.riskSummary !== "目前沒有未完成作業"
      ? course.riskSummary
      : "";
  const ariaLabel = [
    course.name,
    viewMode === "detailed" ? course.teacher : "",
    countLabel,
    riskLabel,
  ].filter(Boolean).join("，");
  return raw(html`
    <article
      class="course-card is-${viewMode}"
      style="${courseStyle(course)}"
      tabindex="0"
      role="link"
      data-course-id="${course.id}"
      aria-label="${ariaLabel}"
    >
      <span class="course-accent"></span>
      <button
        class="course-pin-button ${course.pinned ? "is-pinned" : ""}"
        type="button"
        data-pin-course="${course.id}"
        aria-pressed="${course.pinned}"
        aria-label="${course.pinned ? "取消置頂" : "置頂"} ${course.name}"
      >${raw(icon("pin"))}</button>
      <div class="course-card-body">
        <h3>${course.name}</h3>
        ${viewMode === "detailed" ? raw(html`<p>${course.teacher}</p>`) : ""}
        <p class="course-card-summary">
          ${countLabel}${viewMode === "detailed" && riskLabel ? ` · ${riskLabel}` : ""}
        </p>
        ${viewMode === "compact" && riskLabel
          ? raw(html`<p class="course-risk-summary">${riskLabel}</p>`)
          : ""}
      </div>
    </article>
  `);
}

function coursesMarkup(courses, viewMode) {
  return raw(html`
    <div class="course-grid view-${viewMode}">
      ${courses.map((course) => courseCardMarkup(course, viewMode))}
    </div>
  `);
}

export function renderCourses(root) {
  const { courses, preferences } = getState();
  const sortedCourses = selectSortedCourses(preferences.courseSort);
  const viewMode = preferences.courseViewMode ?? "detailed";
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
                <button class="sort-button" type="button" data-action="sort-courses" aria-label="目前排序：${preferences.courseSort}">
                  <span>${preferences.courseSort}</span>
                  <span aria-hidden="true">⌄</span>
                </button>
                <button
                  class="view-mode-button"
                  type="button"
                  data-action="toggle-course-view"
                  aria-label="${viewMode === "compact" ? "切換為詳細顯示" : "切換為緊湊顯示"}"
                  aria-pressed="${viewMode === "compact"}"
                  title="${viewMode === "compact" ? "切換為詳細顯示" : "切換為緊湊顯示"}"
                >${raw(icon(viewMode === "compact" ? "list" : "grid"))}</button>
              </div>
              <div data-course-results>
                ${coursesMarkup(sortedCourses, viewMode)}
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
  qs("[data-action='toggle-course-view']", root)?.addEventListener("click", () =>
    toggleCourseViewMode(root),
  );
  bindCourseCards(root);
}

function bindCourseCards(root) {
  root.querySelectorAll("[data-pin-course]").forEach((button) => {
    button.addEventListener("click", async (event) => {
      event.stopPropagation();
      const results = button.closest("[data-course-results]");
      const anchor = captureVisibleAnchor(results, "[data-course-id]", "courseId");
      const operation = await runOperation({
        key: `course:pin:${button.dataset.pinCourse}`,
        label: "更新置頂課程",
        location: "課程",
        blockedAction: "更新課程置頂狀態",
        recommendation: "原本排序仍保留；請稍後再試。",
        execute: () => toggleCoursePin(button.dataset.pinCourse),
      });
      if (!operation.ok) return;
      updateCourseResults(results);
      restoreVisibleAnchor(results, "[data-course-id]", "courseId", anchor);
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

function updateCourseResults(root) {
  const results = root?.matches?.("[data-course-results]")
    ? root
    : qs("[data-course-results]", root);
  if (!results) return;
  const { preferences } = getState();
  setHTML(
    results,
    html`${coursesMarkup(
      selectSortedCourses(preferences.courseSort),
      preferences.courseViewMode ?? "detailed",
    )}`,
  );
  bindCourseCards(results);
}

function updateCourseViewModeButton(root) {
  const button = qs("[data-action='toggle-course-view']", root);
  if (!button) return;
  const compact = getState().preferences.courseViewMode === "compact";
  const label = compact ? "切換為詳細顯示" : "切換為緊湊顯示";
  setHTML(button, icon(compact ? "list" : "grid"));
  button.setAttribute("aria-label", label);
  button.setAttribute("title", label);
  button.setAttribute("aria-pressed", String(compact));
}

async function toggleCourseViewMode(root) {
  const results = qs("[data-course-results]", root);
  const anchor = captureVisibleAnchor(results, "[data-course-id]", "courseId");
  const next = getState().preferences.courseViewMode === "compact" ? "detailed" : "compact";
  const operation = await runOperation({
    key: "preferences:course-view",
    label: "切換課程顯示",
    location: "課程",
    blockedAction: "切換課程顯示模式",
    recommendation: "目前顯示與排序不變；請稍後再試。",
    execute: () => setCourseViewMode(next),
  });
  if (!operation.ok) return;
  updateCourseResults(root);
  updateCourseViewModeButton(root);
  restoreVisibleAnchor(results, "[data-course-id]", "courseId", anchor);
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
          <button class="option-row" type="button" role="option" data-course-sort="${option}" aria-selected="${option === current}">
            <span>${option}</span>
            <span class="option-check">${option === current ? "✓" : ""}</span>
          </button>
        `))}
      </div>
    `,
  });
  sheet.querySelectorAll("[data-course-sort]").forEach((button) => {
    button.addEventListener("click", async () => {
      const operation = await runOperation({
        key: "preferences:course-sort",
        label: "變更課程排序",
        location: "課程",
        blockedAction: "儲存課程排序",
        recommendation: "原本排序仍保留；請稍後再試。",
        execute: () => updatePreferences({ courseSort: button.dataset.courseSort }),
      });
      if (!operation.ok) return;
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
