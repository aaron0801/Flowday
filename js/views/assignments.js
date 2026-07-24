import { icon } from "../components/icons.js";
import { assignmentCard, emptyState, pageHeader } from "../components/ui.js";
import { openAddMenu } from "../modals/add-menu.js";
import { openAssignmentForm } from "../modals/assignment-form.js";
import { openCoursePicker } from "../modals/course-picker.js";
import { openRescheduleSheet } from "../modals/reschedule.js";
import { closeSheet, openSheet } from "../modals/sheet.js";
import { navigate } from "../router.js";
import { getCourse, getState, selectCompletedAssignments, updateUi } from "../state.js";
import { getDayDistance } from "../utils/date.js";
import { html, qs, raw, setHTML } from "../utils/dom.js";

let isComposing = false;

function listState() {
  return getState().ui.assignmentList;
}

export function setAssignmentFilter(filter) {
  updateUi("assignmentList", {
    filter: ["未開始", "進行中"].includes(filter) ? filter : "全部",
    overdueOnly: filter === "已逾期",
  });
}

function matchesFilters(assignment, state) {
  if (assignment.status === "已完成") return false;
  if (["未開始", "進行中"].includes(state.filter) && assignment.status !== state.filter) {
    return false;
  }
  if (state.overdueOnly && !(getDayDistance(assignment.dueAt) < 0 && assignment.status !== "已完成")) {
    return false;
  }
  if (state.highPriorityOnly && assignment.priority !== "高") return false;
  if (state.courseId && assignment.courseId !== state.courseId) return false;
  return true;
}

function sortAssignments(assignments, sort) {
  const priority = { 高: 0, 中: 1, 低: 2 };
  return [...assignments].sort((a, b) => {
    if (sort === "最近建立") return b.createdAt.localeCompare(a.createdAt);
    if (sort === "優先度") {
      return priority[a.priority] - priority[b.priority] || a.dueAt.localeCompare(b.dueAt);
    }
    if (sort === "完成進度") return b.progress - a.progress;
    return a.dueAt.localeCompare(b.dueAt);
  });
}

function filteredAssignments() {
  const state = listState();
  const query = state.query.trim().toLocaleLowerCase("zh-Hant");
  return sortAssignments(
    getState().assignments.filter((assignment) => {
      const course = getCourse(assignment.courseId);
      const matchesQuery =
        !query ||
        `${assignment.title} ${course?.name ?? ""}`.toLocaleLowerCase("zh-Hant").includes(query);
      return matchesQuery && matchesFilters(assignment, state);
    }),
    state.sort,
  );
}

function resultsMarkup(assignments) {
  const hasAssignments = getState().assignments.some((assignment) => assignment.status !== "已完成");
  return assignments.length
    ? raw(html`
        <div class="assignment-grid stack">
          ${assignments.map((assignment) => assignmentCard(assignment, getCourse(assignment.courseId)))}
        </div>
      `)
    : emptyState({
        title: hasAssignments ? "找不到符合條件的作業" : "目前沒有作業",
        description: hasAssignments
          ? "調整搜尋或篩選條件後再試一次。"
          : "新增一份作業，開始安排接下來的進度。",
        actionLabel: hasAssignments ? "清除篩選" : "新增作業",
        action: hasAssignments ? "clear-filters" : "add-assignment",
      });
}

function bindResultActions(resultRoot, pageRoot) {
  qs("[data-action='clear-filters']", resultRoot)?.addEventListener("click", () => {
    const field = qs("[data-assignment-search]", pageRoot);
    updateUi("assignmentList", {
      query: "",
      filter: "全部",
      courseId: "",
      overdueOnly: false,
      highPriorityOnly: false,
    });
    if (field) field.value = "";
    updateAssignmentResults(pageRoot);
    updateFilterButtons(pageRoot);
  });
  qs("[data-action='add-assignment']", resultRoot)?.addEventListener("click", () =>
    openAssignmentForm({ onSaved: (id) => navigate(`/assignments/${id}`) }),
  );
  resultRoot.querySelectorAll("[data-assignment-id]").forEach((card) => {
    const open = () => navigate(`/assignments/${card.dataset.assignmentId}`);
    card.addEventListener("click", open);
    card.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        open();
      }
    });
  });
}

function updateAssignmentResults(root) {
  const assignments = filteredAssignments();
  const results = qs("[data-assignment-results]", root);
  if (!results) return;
  setHTML(results, html`${resultsMarkup(assignments)}`);
  qs("[data-assignment-count]", root).textContent = `${assignments.length} 份作業`;
  bindResultActions(results, root);
}

function updateFilterButtons(root) {
  const state = listState();
  root.querySelectorAll("[data-filter]").forEach((button) => {
    const active = button.dataset.filter === state.filter;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-pressed", String(active));
  });
  const advanced = qs("[data-action='advanced-filter']", root);
  advanced?.classList.toggle("has-active-filter", Boolean(
    state.overdueOnly || state.highPriorityOnly || state.courseId,
  ));
  const reschedule = qs("[data-action='reschedule-filtered']", root);
  if (reschedule) reschedule.hidden = !state.overdueOnly;
}

export function renderAssignments(root) {
  const state = listState();
  const assignments = filteredAssignments();
  const filters = ["全部", "未開始", "進行中"];
  const completedCount = selectCompletedAssignments().length;
  setHTML(
    root,
    html`
      <div class="page assignments-page">
        ${pageHeader({
          title: "作業",
          secondaryAction: raw(html`
            <button class="icon-button" type="button" data-action="toggle-search" aria-label="搜尋作業" aria-expanded="${state.searchOpen}">
              ${raw(icon("search"))}
            </button>
          `),
          action: raw(html`
            <button class="icon-button primary" type="button" data-action="add-assignment" aria-label="新增內容">
              ${raw(icon("plus"))}
            </button>
          `),
        })}

        <div class="toolbar">
          <div class="toolbar-row search-toolbar" ${state.searchOpen ? "" : raw("hidden")}>
            <input
              class="search-field"
              type="search"
              value="${state.query}"
              placeholder="搜尋作業或課程"
              aria-label="搜尋作業或課程"
              enterkeyhint="search"
              autocomplete="off"
              data-assignment-search
            />
            <button class="icon-button" type="button" data-action="clear-search" aria-label="清除搜尋" ${state.query ? "" : raw("hidden")}>
              ${raw(icon("close"))}
            </button>
            <button class="text-button" type="button" data-action="close-search">完成</button>
          </div>
          <div class="chip-grid" aria-label="篩選作業">
            ${filters.map((filter) => raw(html`
              <button
                class="chip ${filter === state.filter ? "is-active" : ""}"
                type="button"
                data-filter="${filter}"
                aria-pressed="${filter === state.filter}"
              >
                ${filter}
              </button>
            `))}
            <button class="chip" type="button" data-action="advanced-filter">篩選</button>
          </div>
          <div class="toolbar-row">
            <span class="muted" data-assignment-count>${assignments.length} 份作業</span>
            <span class="toolbar-spacer"></span>
            <button class="sort-button" type="button" data-action="reschedule-filtered" ${state.overdueOnly ? "" : raw("hidden")}>
              重新安排
            </button>
            <button class="sort-button" type="button" data-action="sort-assignments">
              ${state.sort}
              <span aria-hidden="true">⌄</span>
            </button>
          </div>
          <button class="completed-assignments-entry" type="button" data-action="view-completed">
            <span>已完成作業</span>
            <span>${completedCount} 份&nbsp; ›</span>
          </button>
        </div>

        <div data-assignment-results>
          ${resultsMarkup(assignments)}
        </div>
      </div>
    `,
  );
  bindAssignments(root);
}

function bindAssignments(root) {
  const searchRow = qs(".search-toolbar", root);
  const searchInput = qs("[data-assignment-search]", root);
  const clearButton = qs("[data-action='clear-search']", root);
  const searchToggle = qs("[data-action='toggle-search']", root);

  const openSearch = () => {
    searchRow.hidden = false;
    searchToggle.setAttribute("aria-expanded", "true");
    updateUi("assignmentList", { searchOpen: true });
    requestAnimationFrame(() => searchInput.focus({ preventScroll: true }));
  };
  const closeSearch = () => {
    isComposing = false;
    searchInput.value = "";
    searchInput.blur();
    searchRow.hidden = true;
    clearButton.hidden = true;
    searchToggle.setAttribute("aria-expanded", "false");
    updateUi("assignmentList", { searchOpen: false, query: "" });
    updateAssignmentResults(root);
    searchToggle.focus({ preventScroll: true });
  };
  searchToggle.addEventListener("click", () => {
    if (searchRow.hidden) openSearch();
    else closeSearch();
  });
  qs("[data-action='close-search']", root).addEventListener("click", closeSearch);
  clearButton.addEventListener("click", () => {
    searchInput.value = "";
    clearButton.hidden = true;
    updateUi("assignmentList", { query: "" });
    updateAssignmentResults(root);
    searchInput.focus({ preventScroll: true });
  });

  searchInput.addEventListener("compositionstart", () => {
    isComposing = true;
  });
  searchInput.addEventListener("compositionupdate", () => {
    isComposing = true;
  });
  searchInput.addEventListener("compositionend", (event) => {
    isComposing = false;
    updateUi("assignmentList", { query: event.currentTarget.value });
    clearButton.hidden = !event.currentTarget.value;
    updateAssignmentResults(root);
  });
  searchInput.addEventListener("input", (event) => {
    updateUi("assignmentList", { query: event.currentTarget.value });
    clearButton.hidden = !event.currentTarget.value;
    if (!isComposing && !event.isComposing) updateAssignmentResults(root);
  });

  qs("[data-action='add-assignment']", root).addEventListener("click", () => openAddMenu());
  root.querySelectorAll("[data-filter]").forEach((button) => {
    button.addEventListener("click", () => {
      updateUi("assignmentList", { filter: button.dataset.filter });
      updateFilterButtons(root);
      updateAssignmentResults(root);
    });
  });
  qs("[data-action='advanced-filter']", root).addEventListener("click", () => openAdvancedFilters(root));
  qs("[data-action='view-completed']", root).addEventListener("click", () =>
    navigate("/assignments/completed"),
  );
  qs("[data-action='reschedule-filtered']", root).addEventListener("click", () =>
    openRescheduleSheet(() => updateAssignmentResults(root)),
  );
  qs("[data-action='sort-assignments']", root).addEventListener("click", () => openSortSheet(root));
  bindResultActions(qs("[data-assignment-results]", root), root);
}

function openSortSheet(root) {
  const options = ["最快到期", "最近建立", "優先度", "完成進度"];
  const sheet = openSheet({
    title: "排序作業",
    body: html`
      <div class="option-list" role="listbox" aria-label="排序方式">
        ${options.map((option) => raw(html`
          <button
            class="option-row"
            type="button"
            role="option"
            aria-selected="${option === listState().sort}"
            data-sort-option="${option}"
          >
            <span>${option}</span>
            <span class="option-check" aria-hidden="true">${option === listState().sort ? "✓" : ""}</span>
          </button>
        `))}
      </div>
    `,
  });
  sheet.querySelectorAll("[data-sort-option]").forEach((button) => {
    button.addEventListener("click", () => {
      updateUi("assignmentList", { sort: button.dataset.sortOption });
      closeSheet(() => {
        qs("[data-action='sort-assignments']", root).firstChild.textContent = button.dataset.sortOption;
        updateAssignmentResults(root);
      });
    });
  });
}

function openAdvancedFilters(root) {
  const current = { ...listState() };
  const course = getCourse(current.courseId);
  const sheet = openSheet({
    title: "篩選作業",
    body: html`
      <div class="form-grid">
        <label class="toggle-row">
          <span>只顯示已逾期</span>
          <input type="checkbox" data-filter-overdue ${current.overdueOnly ? raw("checked") : ""} />
        </label>
        <label class="toggle-row">
          <span>只顯示高優先度</span>
          <input type="checkbox" data-filter-priority ${current.highPriorityOnly ? raw("checked") : ""} />
        </label>
        <div class="field">
          <span class="field-label">課程</span>
          <button class="picker-button" type="button" data-filter-course>
            <span data-filter-course-label>${course?.name ?? "所有課程"}</span>
            <span aria-hidden="true">›</span>
          </button>
        </div>
        <button class="button ghost" type="button" data-filter-reset>清除進階篩選</button>
      </div>
    `,
    footer: html`
      <button class="button secondary" type="button" data-filter-cancel>取消</button>
      <button class="button primary" type="button" data-filter-apply>套用</button>
    `,
  });
  let courseId = current.courseId;
  qs("[data-filter-course]", sheet).addEventListener("click", () => {
    openCoursePicker({
      selectedId: courseId,
      onSelect: (selected) => {
        courseId = selected?.id ?? "";
        qs("[data-filter-course-label]", sheet).textContent = selected?.name ?? "所有課程";
      },
    });
  });
  qs("[data-filter-reset]", sheet).addEventListener("click", () => {
    courseId = "";
    qs("[data-filter-overdue]", sheet).checked = false;
    qs("[data-filter-priority]", sheet).checked = false;
    qs("[data-filter-course-label]", sheet).textContent = "所有課程";
  });
  qs("[data-filter-cancel]", sheet.parentElement).addEventListener("click", () => closeSheet());
  qs("[data-filter-apply]", sheet.parentElement).addEventListener("click", () => {
    updateUi("assignmentList", {
      courseId,
      overdueOnly: qs("[data-filter-overdue]", sheet).checked,
      highPriorityOnly: qs("[data-filter-priority]", sheet).checked,
    });
    closeSheet(() => {
      updateFilterButtons(root);
      updateAssignmentResults(root);
    });
  });
}
