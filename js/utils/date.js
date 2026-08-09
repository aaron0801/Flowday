const DAY_MS = 86_400_000;
const DATE_FORMATS = new Set(["month-day", "year-month-day", "iso"]);
let datePreferences = {
  timeZone: "system",
  dateFormat: "month-day",
};

function validTimeZone(value) {
  if (!value || value === "system") return "system";
  try {
    new Intl.DateTimeFormat("zh-TW", { timeZone: value }).format(new Date(0));
    return value;
  } catch {
    return "system";
  }
}

function configuredTimeZone() {
  return datePreferences.timeZone === "system" ? undefined : datePreferences.timeZone;
}

function datePartsInTimeZone(value) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: configuredTimeZone(),
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(value);
  const part = (type) => parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

export function configureDatePreferences(value = {}) {
  datePreferences = {
    timeZone: validTimeZone(value.timeZone),
    dateFormat: DATE_FORMATS.has(value.dateFormat) ? value.dateFormat : "month-day",
  };
  return { ...datePreferences };
}

export function currentDatePreferences() {
  return { ...datePreferences };
}

function asDate(value) {
  if (value instanceof Date) return new Date(value.getTime());
  if (typeof value !== "string" || !value) return new Date(Number.NaN);

  const [datePart, timePart = "12:00"] = value.split("T");
  const [year, month, day] = datePart.split("-").map(Number);
  const [hour = 12, minute = 0] = timePart.split(":").map(Number);
  if (![year, month, day, hour, minute].every(Number.isFinite)) return new Date(Number.NaN);
  return new Date(year, month - 1, day, hour, minute, 0, 0);
}

export function localDateKey(date = new Date()) {
  if (typeof date === "string") {
    const literal = date.match(/^(\d{4}-\d{2}-\d{2})(?:T|$)/)?.[1];
    if (literal) return literal;
  }
  const value = asDate(date);
  if (Number.isNaN(value.getTime())) return "";
  if (configuredTimeZone()) return datePartsInTimeZone(value);
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, "0");
  const day = String(value.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function todayKey(reference = new Date()) {
  return localDateKey(reference);
}

export function tomorrowKey(reference = new Date()) {
  const date = asDate(reference);
  date.setHours(12, 0, 0, 0);
  date.setDate(date.getDate() + 1);
  return localDateKey(date);
}

export function parseLocalDate(value) {
  return asDate(value);
}

export function formatLocalDate(value, options = {}) {
  const date = asDate(value);
  if (Number.isNaN(date.getTime())) return "";
  if (!Object.keys(options).length && datePreferences.dateFormat === "iso") {
    return localDateKey(value);
  }
  const preferredOptions = datePreferences.dateFormat === "year-month-day"
    ? { year: "numeric", month: "numeric", day: "numeric" }
    : { month: "numeric", day: "numeric" };
  return new Intl.DateTimeFormat("zh-TW", {
    ...preferredOptions,
    ...options,
  }).format(date);
}

export function isToday(value, reference = new Date()) {
  if (!value) return false;
  return localDateKey(value) === todayKey(reference);
}

export function isTomorrow(value, reference = new Date()) {
  if (!value) return false;
  return localDateKey(value) === tomorrowKey(reference);
}

export function dateFromOffset(offset, time = "23:59", reference = new Date()) {
  const date = asDate(reference);
  date.setHours(12, 0, 0, 0);
  date.setDate(date.getDate() + Number(offset));
  return `${localDateKey(date)}T${time}`;
}

export function getDayDistance(value, reference = new Date()) {
  const target = asDate(value);
  const current = asDate(reference);
  if (Number.isNaN(target.getTime()) || Number.isNaN(current.getTime())) return Number.NaN;
  target.setHours(12, 0, 0, 0);
  current.setHours(12, 0, 0, 0);
  return Math.round((target.getTime() - current.getTime()) / DAY_MS);
}

export function formatDate(value, options = {}) {
  return formatLocalDate(value, options);
}

export function formatDateTime(value) {
  const date = asDate(value);
  if (Number.isNaN(date.getTime())) return "";
  const dateLabel = formatLocalDate(date);
  const timeLabel = new Intl.DateTimeFormat("zh-TW", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
  return `${dateLabel} ${timeLabel}`;
}

export function dueLabel(value, status = "") {
  if (!value || !Number.isFinite(getDayDistance(value))) return "未設定截止";
  if (status === "已完成") return `完成於 ${formatLocalDate(value)}`;
  const distance = getDayDistance(value);
  if (distance < 0) return `逾期 ${Math.abs(distance)} 天`;
  if (distance === 0) return `今天 ${String(value).split("T")[1] ?? "23:59"}`;
  if (distance === 1) return "明天到期";
  return `${distance} 天後到期`;
}

export function remainingLabel(value, status = "") {
  if (!value || !Number.isFinite(getDayDistance(value))) return "未設定截止";
  if (status === "已完成") return "已完成";
  const distance = getDayDistance(value);
  if (distance < 0) return `已逾期 ${Math.abs(distance)} 天`;
  if (distance === 0) return "今天到期";
  return `剩餘 ${distance} 天`;
}

export function todayHeading(reference = new Date()) {
  return new Intl.DateTimeFormat("zh-TW", {
    timeZone: configuredTimeZone(),
    month: "long",
    day: "numeric",
    weekday: "long",
  }).format(reference);
}

export function greeting(reference = new Date()) {
  const hour = configuredTimeZone()
    ? Number(new Intl.DateTimeFormat("en-US", {
        timeZone: configuredTimeZone(),
        hour: "2-digit",
        hourCycle: "h23",
      }).format(reference))
    : reference.getHours();
  if (hour < 5) return "夜深了";
  if (hour < 11) return "早安";
  if (hour < 14) return "午安";
  if (hour < 18) return "下午好";
  return "晚上好";
}

export function combineDateTime(date, time = "23:59") {
  return `${date}T${time || "23:59"}`;
}

// 保留第一階段 API 名稱，避免既有模組在過渡期間各自重做日期轉換。
export const toLocalISO = localDateKey;
