import { icon } from "../components/icons.js";
import { showToast } from "../components/feedback.js";
import { backHeader, courseStyle } from "../components/ui.js";
import { deleteAssignment, reopenAssignment } from "../data/durable-actions.js";
import { runOperation } from "../diagnostics/operations.js";
import { closeSheet, openConfirm, openSheet } from "../modals/sheet.js";
import { navigate } from "../router.js";
import {
  getState,
  selectCompletedAssignments,
  updateUi,
} from "../state.js";
import { formatLocalDate } from "../utils/date.js";
import { html, qs, raw, setHTML } from "../utils/dom.js";

const COMPLETED_SORT_OPTIONS = Object.freeze([
  { value: "newest", label: "最近完成" },
  { value: "oldest", label: "最早完成" },
]);

function normalizeSearch(value) {
  return String(value ?? "").normalize("NFKC").trim().toLocaleLowerCase("zh-Hant");
}

function completedUiState() {
  const stored = getState().ui.completedAssignments ?? {};
  return {
    searchQuery: String(stored.searchQuery ?? ""),
    courseId: String(stored.courseId ?? ""),
    sortMode: COMPLETED_SORT_OPTIONS.some((option) => option.value === stored.sortMode)
      ? stored.sortMode
      : "newest",
  };
}

export function completedAssignmentsViewModel({
  assignments = [],
  courses = [],
  searchQuery = "",
  courseId = "",
  sortMode = "newest",
} = {}) {
  const courseMap = new Map(courses.map((course) => [course.id, course]));
  const availableCourseIds = new Set(assignments.map((assignment) => assignment.courseId));
  const validCourseId = availableCourseIds.has(courseId) ? courseId : "";
  const query = normalizeSearch(searchQuery);
  const visible = assignments
    .filter((assignment) => {
      const course = courseMap.get(assignment.courseId);
      if (validCourseId && assignment.courseId !== validCourseId) return false;
      if (!query) return true;
      return normalizeSearch(`${assignment.title} ${course?.name ?? ""}`).includes(query);
    })
    .sort((a, b) => {
      const compared = String(b.completedAt ?? "").localeCompare(String(a.completedAt ?? ""));
      if (compared) return sortMode === "oldest" ? -compared : compared;
      return String(a.title ?? "").localeCompare(String(b.title ?? ""), "zh-Hant");
    });
  const courseOptions = courses
    .filter((course) => availableCourseIds.has(course.id))
    .sort((a, b) => String(a.name).localeCompare(String(b.name), "zh-Hant"));
  return {
    allCount: assignments.length,
    visible,
    visibleCount: visible.length,
    courseOptions,
    courseId: validCourseId,
    courseLabel: courseMap.get(validCourseId)?.name ?? "全部課程",
    searchQuery: String(searchQuery ?? ""),
    sortMode: COMPLETED_SORT_OPTIONS.some((option) => option.value === sortMode)
      ? sortMode
      : "newest",
    sortLabel: COMPLETED_SORT_OPTIONS.find((option) => option.value === sortMode)?.label
      ?? "最近完成",
    hasFilter: Boolean(query || validCourseId),
  };
}

function currentCompletedModel() {
  const state = getState();
  return completedAssignmentsViewModel({
    assignments: selectCompletedAssignments(),
    courses: state.courses,
    ...completedUiState(),
  });
}

function completionCard(assignment, course) {
  const hasDueDate = Boolean(assignment.dueAt);
  const onTime = hasDueDate && String(assignment.completedAt) <= String(assignment.dueAt);
  const timingLabel = !hasDueDate ? "未設定截止" : onTime ? "準時完成" : "逾期完成";
  return raw(html`
    <article class="completed-assignment-card card" data-completed-id="${assignment.id}">
      <div class="course-line" style="${courseStyle(course)}">
        <span class="course-dot" aria-hidden="true"></span>
        <span>${course?.name ?? "未分類課程"}</span>
      </div>
      <h2>${assignment.title}</h2>
      <div class="completed-assignment-meta">
        <span>完成：${formatLocalDate(assignment.completedAt)}</span>
        <span>${hasDueDate ? `原截止：${formatLocalDate(assignment.dueAt)}` : "未設定截止日期"}</span>
        <span class="status-badge ${hasDueDate ? (onTime ? "is-done" : "is-overdue") : ""}">
          ${timingLabel}
        </span>
      </div>
      <div class="compact-actions">
        <button class="button primary" type="button" data-completed-view>查看詳情</button>
        <button class="button secondary" type="button" data-completed-reopen>重新開啟</button>
        <button class="button ghost danger-text" type="button" data-completed-delete>移到垃圾桶</button>
      </div>
    </article>
  `);
}

export function completedAssignmentsResultsMarkup(model, courses = []) {
  const courseMap = new Map(courses.map((course) => [course.id, course]));
  if (model.visible.length) {
    return html`
      <div class="stack">
        ${model.visible.map((assignment) => completionCard(
          assignment,
          courseMap.get(assignment.courseId),
        ))}
      </div>
    `;
  }
  if (model.allCount) {
    return html`
      <div class="completed-filter-empty card" role="status">
        <strong>${model.searchQuery ? `找不到「${model.searchQuery}」相關的已完成作業` : "這門課目前沒有已完成作業"}</strong>
        <span>可以調整搜尋文字或課程條件。</span>
        <button class="button secondary" type="button" data-completed-reset>清除搜尋與篩選</button>
      </div>
    `;
  }
  return html`
    <div class="empty-state card">
      <div class="empty-state-content">
        <h2>還沒有已完成作業</h2>
        <p>只有你明確標記完成的作業會整理到這裡。</p>
        <a class="button primary" href="#/assignments">查看進行中作業</a>
      </div>
    </div>
  `;
}

export function renderCompletedAssignments(root) {
  const model = currentCompletedModel();
  setHTML(root, html`
    <div class="page completed-assignments-page">
      ${backHeader("已完成作業", "/assignments")}
      <div class="completed-search-control">
        <span aria-hidden="true">${raw(icon("search"))}</span>
        <input
          type="search"
          value="${model.searchQuery}"
          placeholder="搜尋作業或課程"
          aria-label="搜尋已完成作業或課程"
          enterkeyhint="search"
          autocomplete="off"
          data-completed-search
        />
        <button class="text-button" type="button" data-completed-clear ${model.searchQuery ? "" : raw("hidden")}>
          清除
        </button>
      </div>
      <div class="completed-controls" aria-label="已完成作業檢視條件">
        <button class="completed-control-button" type="button" data-completed-course-filter>
          <span data-completed-course-label>${model.courseLabel}</span>
          <span aria-hidden="true">⌄</span>
        </button>
        <button class="completed-control-button" type="button" data-completed-sort>
          <span data-completed-sort-label>${model.sortLabel}</span>
          <span aria-hidden="true">⌄</span>
        </button>
      </div>
      <div class="toolbar-row completed-page-summary">
        <span class="muted" data-completed-count aria-live="polite">
          ${model.hasFilter ? `${model.visibleCount}／${model.allCount} 份` : `${model.allCount} 份`}
        </span>
      </div>
      <div data-completed-results>
        ${raw(completedAssignmentsResultsMarkup(model, getState().courses))}
      </div>
    </div>
  `);
  bindCompletedPage(root);
}

function updateCompletedResults(root) {
  const model = currentCompletedModel();
  const courses = getState().courses;
  qs("[data-completed-course-label]", root).textContent = model.courseLabel;
  qs("[data-completed-sort-label]", root).textContent = model.sortLabel;
  qs("[data-completed-count]", root).textContent = model.hasFilter
    ? `${model.visibleCount}／${model.allCount} 份`
    : `${model.allCount} 份`;
  const results = qs("[data-completed-results]", root);
  setHTML(results, completedAssignmentsResultsMarkup(model, courses));
  bindCompletedCards(results, root);
  qs("[data-completed-reset]", results)?.addEventListener("click", () => {
    const input = qs("[data-completed-search]", root);
    input.value = "";
    qs("[data-completed-clear]", root).hidden = true;
    updateUi("completedAssignments", { searchQuery: "", courseId: "" });
    updateCompletedResults(root);
    input.focus({ preventScroll: true });
  });
}

function openCompletedCourseFilter(root) {
  const model = currentCompletedModel();
  const sheet = openSheet({
    title: "篩選課程",
    body: html`
      <div class="option-list" role="listbox" aria-label="已完成作業課程篩選">
        ${[{ id: "", name: "全部課程" }, ...model.courseOptions].map((course) => raw(html`
          <button
            class="option-row"
            type="button"
            role="option"
            aria-selected="${course.id === model.courseId}"
            data-completed-course-option="${course.id}"
          >
            <span>${course.name}</span>
            <span class="option-check" aria-hidden="true">${course.id === model.courseId ? "✓" : ""}</span>
          </button>
        `))}
      </div>
    `,
  });
  sheet.querySelectorAll("[data-completed-course-option]").forEach((button) => {
    button.addEventListener("click", () => {
      updateUi("completedAssignments", { courseId: button.dataset.completedCourseOption });
      closeSheet(() => updateCompletedResults(root));
    });
  });
}

function openCompletedSort(root) {
  const model = currentCompletedModel();
  const sheet = openSheet({
    title: "完成日期排序",
    body: html`
      <div class="option-list" role="listbox" aria-label="已完成作業排序">
        ${COMPLETED_SORT_OPTIONS.map((option) => raw(html`
          <button
            class="option-row"
            type="button"
            role="option"
            aria-selected="${option.value === model.sortMode}"
            data-completed-sort-option="${option.value}"
          >
            <span>${option.label}</span>
            <span class="option-check" aria-hidden="true">${option.value === model.sortMode ? "✓" : ""}</span>
          </button>
        `))}
      </div>
    `,
  });
  sheet.querySelectorAll("[data-completed-sort-option]").forEach((button) => {
    button.addEventListener("click", () => {
      updateUi("completedAssignments", { sortMode: button.dataset.completedSortOption });
      closeSheet(() => updateCompletedResults(root));
    });
  });
}

function bindCompletedPage(root) {
  const searchInput = qs("[data-completed-search]", root);
  const clearButton = qs("[data-completed-clear]", root);
  let isComposing = false;
  searchInput.addEventListener("compositionstart", () => { isComposing = true; });
  searchInput.addEventListener("compositionupdate", () => { isComposing = true; });
  searchInput.addEventListener("compositionend", (event) => {
    isComposing = false;
    updateUi("completedAssignments", { searchQuery: event.currentTarget.value });
    clearButton.hidden = !event.currentTarget.value;
    updateCompletedResults(root);
  });
  searchInput.addEventListener("input", (event) => {
    clearButton.hidden = !event.currentTarget.value;
    if (isComposing || event.isComposing) return;
    updateUi("completedAssignments", { searchQuery: event.currentTarget.value });
    updateCompletedResults(root);
  });
  clearButton.addEventListener("click", () => {
    searchInput.value = "";
    clearButton.hidden = true;
    updateUi("completedAssignments", { searchQuery: "" });
    updateCompletedResults(root);
    searchInput.focus({ preventScroll: true });
  });
  qs("[data-completed-course-filter]", root).addEventListener("click", () => {
    openCompletedCourseFilter(root);
  });
  qs("[data-completed-sort]", root).addEventListener("click", () => {
    openCompletedSort(root);
  });
  bindCompletedCards(qs("[data-completed-results]", root), root);
  qs("[data-completed-reset]", root)?.addEventListener("click", () => {
    searchInput.value = "";
    clearButton.hidden = true;
    updateUi("completedAssignments", { searchQuery: "", courseId: "" });
    updateCompletedResults(root);
  });
}

function bindCompletedCards(container, pageRoot) {
  container.querySelectorAll("[data-completed-id]").forEach((card) => {
    const assignmentId = card.dataset.completedId;
    qs("[data-completed-view]", card).addEventListener("click", () =>
      navigate(`/assignments/${assignmentId}`),
    );
    qs("[data-completed-reopen]", card).addEventListener("click", () => {
      openConfirm({
        title: "重新開啟這份作業？",
        message: "已完成的製作步驟與交付項目會保留，狀態將依目前內容重新判定。",
        confirmLabel: "重新開啟",
        onConfirm: async () => {
          const result = await runOperation({
            key: `assignment:reopen:${assignmentId}`,
            label: "重新開啟作業",
            location: "作業 → 已完成作業",
            blockedAction: "重新開啟作業",
            recommendation: "作業仍保留在已完成列表；請稍後再試。",
            execute: () => reopenAssignment(assignmentId),
          });
          if (result.ok) {
            updateCompletedResults(pageRoot);
            showToast("作業已移回進行中列表");
          }
        },
      });
    });
    qs("[data-completed-delete]", card).addEventListener("click", () => {
      openConfirm({
        title: `將「${card.querySelector("h2").textContent}」移到垃圾桶？`,
        message: "作業、子任務與交付清單可以稍後從垃圾桶復原。",
        confirmLabel: "移到垃圾桶",
        danger: true,
        onConfirm: async () => {
          const result = await runOperation({
            key: `assignment:delete:${assignmentId}`,
            label: "刪除已完成作業",
            location: "作業 → 已完成作業",
            blockedAction: "將作業移到垃圾桶",
            recommendation: "作業仍保留在已完成列表；請稍後再試。",
            execute: () => deleteAssignment(assignmentId),
          });
          if (result.ok) {
            updateCompletedResults(pageRoot);
            showToast("作業已移到垃圾桶");
          }
        },
      });
    });
  });
}
