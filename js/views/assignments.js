import { icon } from "../components/icons.js";
import { assignmentCard, emptyState, pageHeader } from "../components/ui.js";
import { openAssignmentForm } from "../modals/assignment-form.js";
import { navigate } from "../router.js";
import { getCourse, getState } from "../state.js";
import { getDayDistance } from "../utils/date.js";
import { html, qs, raw, setHTML } from "../utils/dom.js";

const listState = {
  query: "",
  filter: "全部",
  sort: "最快到期",
  searchOpen: false,
};
let searchTimer = null;

export function setAssignmentFilter(filter) {
  listState.filter = filter;
}

function matchesFilter(assignment) {
  switch (listState.filter) {
    case "未開始":
    case "進行中":
    case "已完成":
      return assignment.status === listState.filter;
    case "已逾期":
      return getDayDistance(assignment.dueAt) < 0 && assignment.status !== "已完成";
    case "高優先度":
      return assignment.priority === "高";
    default:
      return true;
  }
}

function sortAssignments(assignments) {
  const priority = { 高: 0, 中: 1, 低: 2 };
  return [...assignments].sort((a, b) => {
    if (listState.sort === "最近建立") return new Date(b.createdAt) - new Date(a.createdAt);
    if (listState.sort === "優先度") return priority[a.priority] - priority[b.priority] || new Date(a.dueAt) - new Date(b.dueAt);
    if (listState.sort === "完成進度") return b.progress - a.progress;
    return new Date(a.dueAt) - new Date(b.dueAt);
  });
}

function filteredAssignments() {
  const query = listState.query.trim().toLocaleLowerCase("zh-Hant");
  return sortAssignments(
    getState().assignments.filter((assignment) => {
      const course = getCourse(assignment.courseId);
      const matchesQuery = !query || `${assignment.title} ${course?.name ?? ""}`.toLocaleLowerCase("zh-Hant").includes(query);
      return matchesQuery && matchesFilter(assignment);
    }),
  );
}

export function renderAssignments(root) {
  const assignments = filteredAssignments();
  const filters = ["全部", "未開始", "進行中", "已完成", "已逾期", "高優先度"];
  setHTML(
    root,
    html`
      <div class="page assignments-page">
        ${pageHeader({
          title: "作業",
          secondaryAction: raw(html`
            <button class="icon-button" type="button" data-action="toggle-search" aria-label="搜尋作業">
              ${raw(icon("search"))}
            </button>
          `),
          action: raw(html`
            <button class="icon-button primary" type="button" data-action="add-assignment" aria-label="新增作業">
              ${raw(icon("plus"))}
            </button>
          `),
        })}

        <div class="toolbar">
          <div class="toolbar-row" ${listState.searchOpen ? "" : raw("hidden")}>
            <input
              class="search-field"
              type="search"
              value="${listState.query}"
              placeholder="搜尋作業或課程"
              aria-label="搜尋作業或課程"
              data-assignment-search
            />
            ${listState.query
              ? raw(html`
                  <button class="icon-button" type="button" data-action="clear-search" aria-label="清除搜尋">
                    ${raw(icon("close"))}
                  </button>
                `)
              : ""}
          </div>
          <div class="chip-row" aria-label="篩選作業">
            ${filters.map((filter) => raw(html`
              <button class="chip ${filter === listState.filter ? "is-active" : ""}" type="button" data-filter="${filter}">
                ${filter}
              </button>
            `))}
          </div>
          <div class="toolbar-row">
            <span class="muted">${assignments.length} 份作業</span>
            <span style="flex: 1"></span>
            <label class="sr-only" for="assignment-sort">排序方式</label>
            <select id="assignment-sort" class="sort-select" data-assignment-sort>
              ${["最快到期", "最近建立", "優先度", "完成進度"].map((sort) => raw(html`
                <option value="${sort}" ${sort === listState.sort ? raw("selected") : ""}>${sort}</option>
              `))}
            </select>
          </div>
        </div>

        ${assignments.length
          ? raw(html`
              <div class="assignment-grid stack">
                ${assignments.map((assignment) => assignmentCard(assignment, getCourse(assignment.courseId)))}
              </div>
            `)
          : emptyState({
              title: getState().assignments.length ? "找不到符合條件的作業" : "目前沒有進行中的作業",
              description: getState().assignments.length ? "調整搜尋或篩選條件後再試一次。" : "新增一份作業，開始安排接下來的進度。",
              actionLabel: getState().assignments.length ? "清除篩選" : "新增作業",
              action: getState().assignments.length ? "clear-filters" : "add-assignment",
            })}
      </div>
    `,
  );
  bindAssignments(root);
}

function bindAssignments(root) {
  qs("[data-action='toggle-search']", root)?.addEventListener("click", () => {
    listState.searchOpen = !listState.searchOpen;
    renderAssignments(root);
    if (listState.searchOpen) qs("[data-assignment-search]", root)?.focus();
  });
  qs("[data-action='add-assignment']", root)?.addEventListener("click", () =>
    openAssignmentForm({ onSaved: () => renderAssignments(root) }),
  );
  qs("[data-action='clear-search']", root)?.addEventListener("click", () => {
    listState.query = "";
    renderAssignments(root);
    qs("[data-assignment-search]", root)?.focus();
  });
  qs("[data-action='clear-filters']", root)?.addEventListener("click", () => {
    listState.query = "";
    listState.filter = "全部";
    renderAssignments(root);
  });
  qs("[data-assignment-search]", root)?.addEventListener("input", (event) => {
    listState.query = event.currentTarget.value;
    window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => {
      renderAssignments(root);
      const field = qs("[data-assignment-search]", root);
      field?.focus();
      field?.setSelectionRange(listState.query.length, listState.query.length);
    }, 120);
  });
  qs("[data-assignment-sort]", root)?.addEventListener("change", (event) => {
    listState.sort = event.currentTarget.value;
    renderAssignments(root);
  });
  root.querySelectorAll("[data-filter]").forEach((button) => {
    button.addEventListener("click", () => {
      listState.filter = button.dataset.filter;
      renderAssignments(root);
    });
  });
  root.querySelectorAll("[data-assignment-id]").forEach((card) => {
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
