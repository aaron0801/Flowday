import { icon } from "./icons.js";
import { html, raw } from "../utils/dom.js";
import { dueLabel } from "../utils/date.js";

export const courseColors = {
  blue: "var(--course-blue)",
  green: "var(--course-green)",
  purple: "var(--course-purple)",
  orange: "var(--course-orange)",
  pink: "var(--course-pink)",
  cyan: "var(--course-cyan)",
  yellow: "var(--course-yellow)",
  gray: "var(--course-gray)",
};

export function courseStyle(course) {
  return `--course-color: ${courseColors[course?.color] ?? courseColors.gray}`;
}

export function statusClass(assignment) {
  const overdue = new Date(assignment.dueAt) < new Date() && assignment.status !== "已完成";
  if (overdue) return "is-overdue";
  if (assignment.status === "已完成") return "is-done";
  if (assignment.status === "進行中") return "is-progress";
  return "";
}

export function statusLabel(assignment) {
  const overdue = new Date(assignment.dueAt) < new Date() && assignment.status !== "已完成";
  return overdue ? "已逾期" : assignment.status;
}

export function progressMarkup(progress) {
  return raw(html`<div class="progress" aria-label="完成進度 ${progress}%"><span style="--progress: ${progress}%"></span></div>`);
}

export function assignmentCard(assignment, course) {
  return raw(html`
    <article class="assignment-card" tabindex="0" role="link" data-assignment-id="${assignment.id}" aria-label="查看 ${assignment.title}">
      <div class="assignment-card-head">
        <div>
          <div class="course-line" style="${courseStyle(course)}">
            <span class="course-dot"></span>
            <span>${course?.name ?? "未分類課程"}</span>
          </div>
          <h3>${assignment.title}</h3>
        </div>
        <span class="status-badge ${statusClass(assignment)}">${statusLabel(assignment)}</span>
      </div>
      <div class="assignment-card-progress">
        ${progressMarkup(assignment.progress)}
        <span>${assignment.progress}%</span>
      </div>
      <div class="assignment-card-meta">
        <span class="${statusClass(assignment) === "is-overdue" ? "danger-text" : ""}">${dueLabel(assignment.dueAt, assignment.status)}</span>
        <span>${assignment.priority}優先度</span>
      </div>
    </article>
  `);
}

export function emptyState({ title, description, actionLabel, action, iconName = "empty" }) {
  return raw(html`
    <div class="empty-state card">
      <div class="empty-state-content">
        <div class="empty-symbol">${raw(icon(iconName))}</div>
        <h2>${title}</h2>
        <p>${description}</p>
        ${actionLabel ? raw(html`<button class="button primary" type="button" data-action="${action}">${actionLabel}</button>`) : ""}
      </div>
    </div>
  `);
}

export function backHeader(title, fallback, action = "") {
  return raw(html`
    <header class="page-header back-header">
      <button class="icon-button" type="button" data-action="back" data-fallback="${fallback}" aria-label="返回">
        ${raw(icon("back"))}
      </button>
      <h1>${title}</h1>
      ${action || raw("<span></span>")}
    </header>
  `);
}

export function pageHeader({ eyebrow = "", title, action = "", secondaryAction = "" }) {
  return raw(html`
    <header class="page-header">
      <div class="page-header-copy">
        ${eyebrow ? raw(html`<p>${eyebrow}</p>`) : ""}
        <h1>${title}</h1>
      </div>
      <div class="page-header-actions">
        ${secondaryAction || ""}
        ${action || ""}
      </div>
    </header>
  `);
}

export function checkMarkup({ checked, label, assignmentId, itemId, type = "subtask" }) {
  return raw(html`
    <label class="check-control" aria-label="${checked ? "標示為未完成" : "標示為完成"}：${label}">
      <input
        type="checkbox"
        data-check-type="${type}"
        data-assignment-id="${assignmentId}"
        data-item-id="${itemId}"
        ${checked ? raw("checked") : ""}
      />
      <span class="check-mark">${raw(icon("check"))}</span>
    </label>
  `);
}
