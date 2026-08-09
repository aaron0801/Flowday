import { icon } from "../components/icons.js";
import { showToast } from "../components/feedback.js";
import {
  assignmentCard,
  compactAssignmentCard,
  emptyState,
  pageHeader,
} from "../components/ui.js";
import { openAddMenu } from "../modals/add-menu.js";
import { openAssignmentForm } from "../modals/assignment-form.js";
import { openCoursePicker } from "../modals/course-picker.js";
import { openRescheduleSheet } from "../modals/reschedule.js";
import { openBatchAssignmentActions } from "../modals/assignment-actions.js";
import { closeSheet, openSheet } from "../modals/sheet.js";
import { navigate } from "../router.js";
import { runOperation } from "../diagnostics/operations.js";
import {
  setAssignmentSort,
  setAssignmentViewMode,
} from "../data/durable-actions.js";
import {
  clearAssignmentAdvancedFilter,
  clearAssignmentAdvancedFilters,
  consumeAssignmentFilterRestoreNotice,
  getCourse,
  resetAssignmentListFilters,
  selectAssignmentList,
  selectCompletedAssignments,
  setAssignmentAdvancedFilters,
  setAssignmentSearchOpen,
  setAssignmentSearchQuery,
  setAssignmentStatusFilter,
} from "../state.js";
import { html, qs, raw, setHTML } from "../utils/dom.js";
import { captureVisibleAnchor, restoreVisibleAnchor } from "../utils/view-mode.js";

let isComposing = false;

function listState() {
  return selectAssignmentList();
}

export function setAssignmentFilter(filter) {
  setAssignmentStatusFilter(["未開始", "進行中"].includes(filter) ? filter : "全部");
  if (filter === "已逾期") setAssignmentAdvancedFilters({ overdueOnly: true });
}

function emptyResultsMarkup(result) {
  const filterLabels = result.activeAdvancedFilters.map((item) => item.label).join("、");
  if (result.emptyReason === "no-assignments") {
    return emptyState({
      title: "還沒有作業",
      description: "新增一份作業，開始安排接下來的進度。",
      actionLabel: "新增作業",
      action: "add-assignment",
    });
  }
  if (result.emptyReason === "not-started") {
    return emptyState({
      title: "沒有未開始的作業",
      description: "所有作業都已經開始處理。",
      actionLabel: "查看全部作業",
      action: "view-all-assignments",
    });
  }
  if (result.emptyReason === "in-progress") {
    return emptyState({
      title: "目前沒有進行中的作業",
      description: "可以從未開始作業中選一份開始。",
      actionLabel: "查看未開始作業",
      action: "view-not-started",
    });
  }
  if (result.emptyReason === "search-and-advanced") {
    return emptyState({
      title: `找不到「${result.searchQuery.trim()}」相關作業`,
      description: `目前同時套用：${filterLabels}`,
      actions: [
        { label: "清除搜尋", action: "clear-search-results" },
        { label: "清除篩選", action: "clear-advanced-filters" },
        { label: "全部重設", action: "reset-all-filters" },
      ],
    });
  }
  if (result.emptyReason === "search") {
    return emptyState({
      title: `找不到「${result.searchQuery.trim()}」相關作業`,
      description: "主狀態與進階篩選會保留。",
      actionLabel: "清除搜尋",
      action: "clear-search-results",
    });
  }
  if (result.emptyReason === "advanced") {
    return emptyState({
      title: "沒有符合目前條件的作業",
      description: filterLabels || "請調整進階篩選條件。",
      actionLabel: "清除全部條件",
      action: "clear-advanced-filters",
    });
  }
  return emptyState({
    title: "目前沒有符合條件的作業",
    description: "切回全部作業後再試一次。",
    actionLabel: "查看全部作業",
    action: "view-all-assignments",
  });
}

function resultsMarkup(result) {
  const card = result.viewMode === "compact" ? compactAssignmentCard : assignmentCard;
  return result.assignments.length
    ? raw(html`
        <div class="assignment-grid view-${result.viewMode}">
          ${result.assignments.map((assignment) => card(assignment, getCourse(assignment.courseId)))}
        </div>
      `)
    : emptyResultsMarkup(result);
}

function bindResultActions(resultRoot, pageRoot) {
  qs("[data-action='view-all-assignments']", resultRoot)?.addEventListener("click", () => {
    setAssignmentStatusFilter("全部");
    updateAssignmentPage(pageRoot);
  });
  qs("[data-action='view-not-started']", resultRoot)?.addEventListener("click", () => {
    setAssignmentStatusFilter("未開始");
    updateAssignmentPage(pageRoot);
  });
  qs("[data-action='clear-search-results']", resultRoot)?.addEventListener("click", () => {
    const field = qs("[data-assignment-search]", pageRoot);
    if (field) field.value = "";
    setAssignmentSearchQuery("");
    updateAssignmentPage(pageRoot);
  });
  qs("[data-action='clear-advanced-filters']", resultRoot)?.addEventListener("click", () => {
    clearAssignmentAdvancedFilters();
    updateAssignmentPage(pageRoot);
  });
  qs("[data-action='reset-all-filters']", resultRoot)?.addEventListener("click", () => {
    const field = qs("[data-assignment-search]", pageRoot);
    if (field) field.value = "";
    resetAssignmentListFilters();
    updateAssignmentPage(pageRoot);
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
  const result = selectAssignmentList();
  const results = qs("[data-assignment-results]", root);
  if (!results) return;
  setHTML(results, html`${resultsMarkup(result)}`);
  qs("[data-assignment-count]", root).textContent = result.countLabel;
  bindResultActions(results, root);
}

function updateAssignmentViewModeButton(root) {
  const button = qs("[data-action='toggle-assignment-view']", root);
  if (!button) return;
  const compact = selectAssignmentList().viewMode === "compact";
  const label = compact ? "切換為詳細顯示" : "切換為緊湊顯示";
  setHTML(button, icon(compact ? "list" : "grid"));
  button.setAttribute("aria-label", label);
  button.setAttribute("title", label);
  button.setAttribute("aria-pressed", String(compact));
}

async function toggleAssignmentViewMode(root) {
  const results = qs("[data-assignment-results]", root);
  const anchor = captureVisibleAnchor(
    results,
    "[data-assignment-id]",
    "assignmentId",
  );
  const next = selectAssignmentList().viewMode === "compact" ? "detailed" : "compact";
  const operation = await runOperation({
    key: "preferences:assignment-view",
    label: "切換作業顯示",
    location: "作業",
    blockedAction: "切換作業顯示模式",
    recommendation: "目前顯示與排序不變；請稍後再試。",
    execute: () => setAssignmentViewMode(next),
  });
  if (!operation.ok) return;
  updateAssignmentResults(root);
  updateAssignmentViewModeButton(root);
  restoreVisibleAnchor(
    results,
    "[data-assignment-id]",
    "assignmentId",
    anchor,
  );
}

function updateFilterButtons(root) {
  const state = listState();
  root.querySelectorAll("[data-filter]").forEach((button) => {
    const active = button.dataset.filter === state.statusFilter;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-pressed", String(active));
  });
  const advanced = qs("[data-action='advanced-filter']", root);
  if (advanced) {
    advanced.classList.toggle("has-active-filter", state.advancedFilterCount > 0);
    advanced.textContent = state.advancedFilterCount
      ? `篩選 ${state.advancedFilterCount}`
      : "篩選";
    advanced.setAttribute(
      "aria-label",
      state.advancedFilterCount
        ? `篩選，已啟用 ${state.advancedFilterCount} 個進階條件`
        : "篩選作業",
    );
  }
}

function activeFilterMarkup(result) {
  if (!result.activeAdvancedFilters.length) return "";
  return raw(html`
    <div class="active-filter-list" aria-label="已套用的進階篩選">
      ${result.activeAdvancedFilters.map((filter) => raw(html`
        <button
          class="active-filter-chip"
          type="button"
          data-remove-advanced-filter="${filter.key}"
          aria-label="${filter.ariaLabel}"
        >
          <span>${filter.label}</span>
          <span aria-hidden="true">×</span>
        </button>
      `))}
      <button class="active-filter-clear" type="button" data-clear-advanced-filters>
        清除全部
      </button>
      ${result.advancedFilters.overdueOnly
        ? raw(html`
            <button class="active-filter-clear" type="button" data-action="reschedule-filtered">
              重新安排
            </button>
          `)
        : ""}
    </div>
  `);
}

function updateActiveFilterRow(root) {
  const result = selectAssignmentList();
  const row = qs("[data-active-filter-row]", root);
  if (!row) return;
  setHTML(row, html`${activeFilterMarkup(result)}`);
  row.hidden = !result.activeAdvancedFilters.length;
  row.querySelectorAll("[data-remove-advanced-filter]").forEach((button) => {
    button.addEventListener("click", () => {
      clearAssignmentAdvancedFilter(button.dataset.removeAdvancedFilter);
      updateAssignmentPage(root);
    });
  });
  qs("[data-clear-advanced-filters]", row)?.addEventListener("click", () => {
    clearAssignmentAdvancedFilters();
    updateAssignmentPage(root);
  });
  qs("[data-action='reschedule-filtered']", row)?.addEventListener("click", () =>
    openRescheduleSheet(() => updateAssignmentPage(root)),
  );
}

function updateAssignmentPage(root) {
  updateFilterButtons(root);
  updateActiveFilterRow(root);
  updateAssignmentResults(root);
}

export function renderAssignments(root) {
  const state = listState();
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
              value="${state.searchQuery}"
              placeholder="搜尋作業或課程"
              aria-label="搜尋作業或課程"
              enterkeyhint="search"
              autocomplete="off"
              data-assignment-search
            />
            <button class="icon-button" type="button" data-action="clear-search" aria-label="清除搜尋" ${state.searchQuery ? "" : raw("hidden")}>
              ${raw(icon("close"))}
            </button>
            <button class="text-button" type="button" data-action="close-search">完成</button>
          </div>
          <div class="chip-grid" aria-label="篩選作業">
            ${filters.map((filter) => raw(html`
              <button
                class="chip ${filter === state.statusFilter ? "is-active" : ""}"
                type="button"
                data-filter="${filter}"
                aria-pressed="${filter === state.statusFilter}"
              >
                ${filter}
              </button>
            `))}
            <button
              class="chip ${state.advancedFilterCount ? "has-active-filter" : ""}"
              type="button"
              data-action="advanced-filter"
              aria-label="${state.advancedFilterCount
                ? `篩選，已啟用 ${state.advancedFilterCount} 個進階條件`
                : "篩選作業"}"
            >${state.advancedFilterCount ? `篩選 ${state.advancedFilterCount}` : "篩選"}</button>
          </div>
          <div class="toolbar-row assignment-list-meta">
            <span class="muted" data-assignment-count>${state.countLabel}</span>
            <span class="toolbar-spacer"></span>
            <button class="sort-button" type="button" data-action="sort-assignments" aria-label="目前排序：${state.sortMode}">
              <span data-assignment-sort-label>${state.sortMode}</span>
              <span aria-hidden="true">⌄</span>
            </button>
            <button
              class="view-mode-button"
              type="button"
              data-action="toggle-assignment-view"
              aria-label="${state.viewMode === "compact" ? "切換為詳細顯示" : "切換為緊湊顯示"}"
              aria-pressed="${state.viewMode === "compact"}"
              title="${state.viewMode === "compact" ? "切換為詳細顯示" : "切換為緊湊顯示"}"
            >
              ${raw(icon(state.viewMode === "compact" ? "list" : "grid"))}
            </button>
          </div>
          <div data-active-filter-row ${state.activeAdvancedFilters.length ? "" : raw("hidden")}>
            ${activeFilterMarkup(state)}
          </div>
          ${state.assignments.length || completedCount
            ? raw(html`
                <div class="completed-inline-row assignment-secondary-actions">
                  ${state.assignments.length
                    ? raw(html`
                        <button class="text-button assignment-select-button" type="button" data-action="batch-assignments" aria-label="選取多份作業進行批次操作">
                          選取多份
                        </button>
                      `)
                    : ""}
                  ${completedCount
                    ? raw(html`
                        <button class="completed-inline-entry" type="button" data-action="view-completed">
                          已完成 ${completedCount} <span aria-hidden="true">›</span>
                        </button>
                      `)
                    : ""}
                </div>
              `)
            : ""}
        </div>

        <div data-assignment-results>
          ${resultsMarkup(state)}
        </div>
      </div>
    `,
  );
  bindAssignments(root);
  if (consumeAssignmentFilterRestoreNotice()) {
    showToast("已套用上次的篩選條件", {
      actionLabel: "清除",
      duration: 5000,
      onAction: () => {
        clearAssignmentAdvancedFilters();
        setAssignmentStatusFilter("全部");
        updateAssignmentPage(root);
      },
    });
  }
}

function bindAssignments(root) {
  const searchRow = qs(".search-toolbar", root);
  const searchInput = qs("[data-assignment-search]", root);
  const clearButton = qs("[data-action='clear-search']", root);
  const searchToggle = qs("[data-action='toggle-search']", root);

  const openSearch = () => {
    searchRow.hidden = false;
    searchToggle.setAttribute("aria-expanded", "true");
    setAssignmentSearchOpen(true);
    requestAnimationFrame(() => searchInput.focus({ preventScroll: true }));
  };
  const closeSearch = () => {
    isComposing = false;
    searchInput.value = "";
    searchInput.blur();
    searchRow.hidden = true;
    clearButton.hidden = true;
    searchToggle.setAttribute("aria-expanded", "false");
    setAssignmentSearchOpen(false);
    setAssignmentSearchQuery("");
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
    setAssignmentSearchQuery("");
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
    setAssignmentSearchQuery(event.currentTarget.value);
    clearButton.hidden = !event.currentTarget.value;
    updateAssignmentResults(root);
  });
  searchInput.addEventListener("input", (event) => {
    clearButton.hidden = !event.currentTarget.value;
    if (isComposing || event.isComposing) return;
    setAssignmentSearchQuery(event.currentTarget.value);
    updateAssignmentResults(root);
  });

  qs("[data-action='add-assignment']", root).addEventListener("click", () => openAddMenu());
  root.querySelectorAll("[data-filter]").forEach((button) => {
    button.addEventListener("click", () => {
      setAssignmentStatusFilter(button.dataset.filter);
      updateAssignmentPage(root);
    });
  });
  qs("[data-action='advanced-filter']", root).addEventListener("click", () => openAdvancedFilters(root));
  qs("[data-action='view-completed']", root)?.addEventListener("click", () =>
    navigate("/assignments/completed"),
  );
  qs("[data-action='sort-assignments']", root).addEventListener("click", () => openSortSheet(root));
  qs("[data-action='batch-assignments']", root)?.addEventListener("click", () =>
    openBatchAssignmentActions({
      assignments: selectAssignmentList().assignments,
      onChanged: () => updateAssignmentPage(root),
    }),
  );
  qs("[data-action='toggle-assignment-view']", root).addEventListener("click", () =>
    toggleAssignmentViewMode(root),
  );
  updateActiveFilterRow(root);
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
            aria-selected="${option === listState().sortMode}"
            data-sort-option="${option}"
          >
            <span>${option}</span>
            <span class="option-check" aria-hidden="true">${option === listState().sortMode ? "✓" : ""}</span>
          </button>
        `))}
      </div>
    `,
  });
  sheet.querySelectorAll("[data-sort-option]").forEach((button) => {
    button.addEventListener("click", async () => {
      const operation = await runOperation({
        key: "preferences:assignment-sort",
        label: "變更作業排序",
        location: "作業",
        blockedAction: "儲存作業排序",
        recommendation: "原本排序仍保留；請稍後再試。",
        execute: () => setAssignmentSort(button.dataset.sortOption),
      });
      if (!operation.ok) return;
      closeSheet(() => {
        qs("[data-assignment-sort-label]", root).textContent = button.dataset.sortOption;
        qs("[data-action='sort-assignments']", root).setAttribute(
          "aria-label",
          `目前排序：${button.dataset.sortOption}`,
        );
        updateAssignmentPage(root);
      });
    });
  });
}

function openAdvancedFilters(root) {
  const current = listState();
  const advanced = current.advancedFilters;
  const course = getCourse(advanced.courseId);
  const sheet = openSheet({
    title: "篩選作業",
    body: html`
      <div class="form-grid">
        <label class="toggle-row">
          <span>只顯示已逾期</span>
          <input type="checkbox" data-filter-overdue ${advanced.overdueOnly ? raw("checked") : ""} />
        </label>
        <label class="toggle-row">
          <span>只顯示高優先度</span>
          <input type="checkbox" data-filter-priority ${advanced.highPriorityOnly ? raw("checked") : ""} />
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
  let courseId = advanced.courseId;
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
    setAssignmentAdvancedFilters({
      courseId,
      overdueOnly: qs("[data-filter-overdue]", sheet).checked,
      highPriorityOnly: qs("[data-filter-priority]", sheet).checked,
    });
    closeSheet(() => {
      updateAssignmentPage(root);
    });
  });
}
