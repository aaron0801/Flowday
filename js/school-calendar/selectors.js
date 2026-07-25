import { formatLocalDate, getDayDistance, localDateKey, parseLocalDate } from "../utils/date.js";

export function schoolEventDateLabel(event, {
  includeYear = false,
} = {}) {
  const options = includeYear ? { year: "numeric", month: "numeric", day: "numeric" } : {};
  const start = formatLocalDate(event.startDate, options);
  const end = formatLocalDate(event.endDate, options);
  return event.startDate === event.endDate ? start : `${start}－${end}`;
}

export function schoolEventDistanceLabel(event, reference = new Date()) {
  const startDistance = getDayDistance(event.startDate, reference);
  const endDistance = getDayDistance(event.endDate, reference);
  if (!Number.isFinite(startDistance) || !Number.isFinite(endDistance)) return "日期待確認";
  if (startDistance > 1) return `${startDistance} 天後`;
  if (startDistance === 1) return "明天";
  if (startDistance === 0) return "今天";
  if (endDistance >= 0) return "進行中";
  return `已過 ${Math.abs(endDistance)} 天`;
}

function endOfWeek(reference) {
  const date = parseLocalDate(localDateKey(reference));
  const weekday = date.getDay();
  const days = weekday === 0 ? 0 : 7 - weekday;
  date.setDate(date.getDate() + days);
  return localDateKey(date);
}

function endOfMonth(reference) {
  const date = parseLocalDate(localDateKey(reference));
  return localDateKey(new Date(date.getFullYear(), date.getMonth() + 1, 0, 12));
}

export function groupSchoolCalendarEvents(events = [], reference = new Date()) {
  const today = localDateKey(reference);
  const weekEnd = endOfWeek(reference);
  const monthEnd = endOfMonth(reference);
  const groups = [
    { key: "today", label: "今天", events: [] },
    { key: "week", label: "本週", events: [] },
    { key: "month", label: "本月", events: [] },
    { key: "later", label: "稍後", events: [] },
    { key: "past", label: "已過日期", events: [] },
  ];
  events.forEach((event) => {
    if (event.endDate < today) groups[4].events.push(event);
    else if (event.startDate <= today && event.endDate >= today) groups[0].events.push(event);
    else if (event.startDate <= weekEnd) groups[1].events.push(event);
    else if (event.startDate <= monthEnd) groups[2].events.push(event);
    else groups[3].events.push(event);
  });
  return groups.filter((group) => group.events.length);
}

export function monthCalendarMatrix(monthKey, events = [], weekStart = "sunday") {
  if (!/^\d{4}-\d{2}$/.test(String(monthKey))) return [];
  const [year, month] = monthKey.split("-").map(Number);
  const first = new Date(year, month - 1, 1, 12);
  const last = new Date(year, month, 0, 12);
  const leading = weekStart === "monday"
    ? (first.getDay() + 6) % 7
    : first.getDay();
  const days = [];
  for (let index = 0; index < leading; index += 1) days.push(null);
  for (let day = 1; day <= last.getDate(); day += 1) {
    const date = localDateKey(new Date(year, month - 1, day, 12));
    days.push({
      date,
      day,
      events: events.filter((event) => event.startDate <= date && event.endDate >= date),
    });
  }
  while (days.length % 7) days.push(null);
  return days;
}

export function moveMonth(monthKey, amount) {
  const [year, month] = String(monthKey).split("-").map(Number);
  const date = new Date(year, month - 1 + Number(amount), 1, 12);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

export function monthLabel(monthKey) {
  const [year, month] = String(monthKey).split("-").map(Number);
  return new Intl.DateTimeFormat("zh-TW", {
    year: "numeric",
    month: "long",
  }).format(new Date(year, month - 1, 1, 12));
}
