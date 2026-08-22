import { icon } from "./icons.js";
import { html, qsa, raw } from "../utils/dom.js";
import { dueLabel, formatLocalDate, parseLocalDate } from "../utils/date.js";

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
  const status = assignment.displayStatus ?? assignment.status;
  if (status === "已完成") return "is-done";
  if (status === "待確認完成") return "is-review";
  if (status === "進行中") return "is-progress";
  return "";
}

export function statusLabel(assignment) {
  return assignment.displayStatus ?? assignment.status;
}

export function progressMarkup(progress) {
  const value = Number.isFinite(progress) ? Math.min(100, Math.max(0, progress)) : 0;
  const label = Number.isFinite(progress) ? `完成進度 ${value}%` : "完成進度未設定";
  return raw(html`<div class="progress" aria-label="${label}"><span style="--progress: ${value}%"></span></div>`);
}

export function assignmentCard(assignment, course) {
  const progressValue = assignment.progressLabel ?? "未設定";
  const spokenProgress = assignment.spokenProgress ?? "進度未設定";
  const ariaLabel = [
    course?.name ?? "未分類課程",
    assignment.title,
    statusLabel(assignment),
    spokenProgress,
    dueLabel(assignment.dueAt, assignment.status),
  ].filter(Boolean).join("，");
  return raw(html`
    <article class="assignment-card" tabindex="0" role="link" data-assignment-id="${assignment.id}" aria-label="${ariaLabel}">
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
      <div class="assignment-card-progress ${progressValue ? "" : "without-value"}">
        ${progressMarkup(assignment.progress)}
        ${progressValue ? raw(html`<span>${progressValue}</span>`) : ""}
      </div>
      <div class="assignment-card-meta">
        <span class="${assignment.isOverdue ? "danger-text" : ""}">${dueLabel(assignment.dueAt, assignment.status)}</span>
      </div>
    </article>
  `);
}

export function compactAssignmentCard(assignment, course) {
  const due = dueLabel(assignment.dueAt, assignment.status);
  const statusOrProgress =
    assignment.status === "未開始"
      ? "未開始"
      : assignment.displayStatus === "待確認完成"
        ? "待確認完成"
        : assignment.progressLabel || statusLabel(assignment);
  const ariaLabel = [
    course?.name ?? "未分類課程",
    assignment.title,
    statusLabel(assignment),
    assignment.spokenProgress,
    due,
  ].filter(Boolean).join("，");
  return raw(html`
    <article
      class="assignment-card is-compact"
      tabindex="0"
      role="link"
      data-assignment-id="${assignment.id}"
      aria-label="${ariaLabel}"
    >
      <div class="compact-card-course course-line" style="${courseStyle(course)}">
        <span class="course-dot"></span>
        <span>${course?.name ?? "未分類課程"}</span>
      </div>
      <h3>${assignment.title}</h3>
      <div class="compact-card-meta">
        <span class="${assignment.isOverdue ? "danger-text" : ""}">${due}</span>
        <strong>${statusOrProgress}</strong>
      </div>
    </article>
  `);
}

export function emptyState({
  title,
  description,
  actionLabel,
  action,
  actions = [],
  iconName = "empty",
}) {
  const renderedActions = actions.length
    ? actions
    : actionLabel
      ? [{ label: actionLabel, action }]
      : [];
  return raw(html`
    <div class="empty-state card">
      <div class="empty-state-content">
        <div class="empty-symbol">${raw(icon(iconName))}</div>
        <h2>${title}</h2>
        <p>${description}</p>
        ${renderedActions.length
          ? raw(html`
              <div class="empty-state-actions">
                ${renderedActions.map((item, index) => raw(html`
                  <button
                    class="button ${index === 0 ? "primary" : "secondary"}"
                    type="button"
                    data-action="${item.action}"
                  >${item.label}</button>
                `))}
              </div>
            `)
          : ""}
      </div>
    </div>
  `);
}

export function missingEntityPage({
  title,
  heading,
  description,
  fallback,
  actionLabel,
}) {
  return html`
    <div class="page">
      ${backHeader(title, fallback)}
      <div class="empty-state card">
        <div class="empty-state-content">
          <div class="empty-symbol">${raw(icon("empty"))}</div>
          <h2>${heading}</h2>
          <p>${description}</p>
          <a class="button primary" href="#${fallback}">${actionLabel}</a>
        </div>
      </div>
    </div>
  `;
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

function dateSettingValue(input) {
  if (!input.value) return "未設定";
  if (input.type === "time") return input.value;
  const date = parseLocalDate(input.value);
  const includeYear = date.getFullYear() !== new Date().getFullYear();
  return formatLocalDate(input.value, includeYear ? { year: "numeric" } : {});
}

export function bindDateSettingRows(root) {
  qsa(".date-setting-row", root).forEach((row) => {
    const input = row.querySelector('input[type="date"], input[type="time"]');
    const value = row.querySelector("[data-date-setting-value]");
    if (!input || !value) return;
    const sync = () => {
      value.textContent = dateSettingValue(input);
      value.classList.toggle("is-empty", !input.value);
    };
    input.addEventListener("input", sync);
    input.addEventListener("change", sync);
    sync();
  });
}

export function settingsPickerRow({ label, name, value, options, description = "" }) {
  const selected = options.find(([optionValue]) => optionValue === value) ?? options[0];
  return raw(html`
    <label class="settings-row settings-picker-row">
      <span><strong>${label}</strong>${description ? raw(html`<small>${description}</small>`) : ""}</span>
      <span class="settings-picker-control">
        <span data-settings-picker-value>${selected?.[1] ?? "未設定"}</span>
        <span aria-hidden="true">›</span>
        <select name="${name}" aria-label="${label}">
          ${options.map(([optionValue, optionLabel]) => raw(html`
            <option value="${optionValue}" ${optionValue === value ? raw("selected") : ""}>${optionLabel}</option>
          `))}
        </select>
      </span>
    </label>
  `);
}

export function bindSettingsPickerRows(root) {
  qsa(".settings-picker-row", root).forEach((row) => {
    const select = row.querySelector("select");
    const value = row.querySelector("[data-settings-picker-value]");
    if (!select || !value) return;
    const sync = () => {
      value.textContent = select.selectedOptions[0]?.textContent ?? "未設定";
    };
    select.addEventListener("change", sync);
    sync();
  });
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
