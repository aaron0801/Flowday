import { icon } from "../components/icons.js";
import { courseStyle } from "../components/ui.js";
import { formatLocalDate } from "../utils/date.js";
import { html, raw } from "../utils/dom.js";

const SOURCE_LABELS = Object.freeze({
  assignment: "作業",
  "assignment-task": "安排任務",
  "school-event": "校務",
  timetable: "課程",
  thing: "行程",
});

export function agendaDateLabel(item, { includeYear = false } = {}) {
  if (!item.hasDate) return "未設定日期";
  const options = includeYear
    ? { year: "numeric", month: "numeric", day: "numeric" }
    : {};
  const start = formatLocalDate(item.startDate, options);
  const end = item.endDate && item.endDate !== item.startDate
    ? `－${formatLocalDate(item.endDate, options)}`
    : "";
  const time = item.startTime
    ? `${item.startTime}${item.endTime ? `－${item.endTime}` : ""}`
    : "全天";
  return `${start}${end}・${time}`;
}
function agendaItemContent(item) {
  const source = item.categoryLabel || SOURCE_LABELS[item.sourceType] || "行程";
  return raw(html`
    <span class="agenda-item-accent" style="${courseStyle({ color: item.courseColor })}"></span>
    <span class="agenda-item-copy">
      <span class="agenda-item-context">${item.courseName || source}</span>
      <strong>${item.title}</strong>
      ${item.subtitle ? raw(html`<small>${item.subtitle}</small>`) : ""}
    </span>
    <span class="agenda-item-meta">
      <span>${item.startTime || (item.allDay ? "全天" : "")}</span>
      <small>${item.statusLabel}</small>
    </span>
  `);
}

export function agendaItemMarkup(item, {
  onOpenItem = null,
} = {}) {
  const content = agendaItemContent(item);
  const className = `agenda-item ${item.completed ? "is-completed" : ""}`;
  if (typeof onOpenItem === "function") {
    return raw(html`
      <button
        class="${className}"
        type="button"
        data-agenda-open="${item.id}"
        aria-label="${item.accessibilityLabel}"
      >${content}</button>
    `);
  }
  if (item.route) {
    return raw(html`
      <a
        class="${className}"
        href="#${item.route}"
        data-agenda-open="${item.id}"
        aria-label="${item.accessibilityLabel}"
      >${content}</a>
    `);
  }
  return raw(html`
    <article class="${className}" aria-label="${item.accessibilityLabel}">
      ${content}
    </article>
  `);
}

export function inlineAgendaEmpty({
  title,
  description,
  actionLabel = "",
  action = "",
} = {}) {
  return raw(html`
    <div class="agenda-inline-empty">
      <span class="agenda-inline-empty-icon">${raw(icon("calendar"))}</span>
      <span>
        <strong>${title}</strong>
        <small>${description}</small>
      </span>
      ${actionLabel && action
        ? raw(html`
            <button class="text-button" type="button" data-agenda-empty-action="${action}">
              ${actionLabel}
            </button>
          `)
        : ""}
    </div>
  `);
}

export function agendaPeriodNavigation({
  label,
  previousLabel,
  nextLabel,
}) {
  return raw(html`
    <div class="agenda-period-navigation">
      <button
        class="icon-button"
        type="button"
        data-agenda-period="-1"
        aria-label="${previousLabel}"
      >${raw(icon("back"))}</button>
      <strong aria-live="polite">${label}</strong>
      <button
        class="icon-button agenda-next-button"
        type="button"
        data-agenda-period="1"
        aria-label="${nextLabel}"
      >${raw(icon("back"))}</button>
    </div>
  `);
}
