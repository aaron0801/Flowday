const DAY_MS = 86_400_000;

export function toLocalISO(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function dateFromOffset(offset, time = "23:59") {
  const date = new Date();
  date.setHours(12, 0, 0, 0);
  date.setDate(date.getDate() + offset);
  return `${toLocalISO(date)}T${time}`;
}

export function parseLocalDate(dateTime) {
  if (!dateTime) return new Date();
  const [datePart, timePart = "23:59"] = dateTime.split("T");
  const [year, month, day] = datePart.split("-").map(Number);
  const [hour, minute] = timePart.split(":").map(Number);
  return new Date(year, month - 1, day, hour, minute);
}

export function formatDate(dateTime, options = {}) {
  return new Intl.DateTimeFormat("zh-TW", {
    month: "numeric",
    day: "numeric",
    ...options,
  }).format(parseLocalDate(dateTime));
}

export function formatDateTime(dateTime) {
  const date = parseLocalDate(dateTime);
  const dateLabel = new Intl.DateTimeFormat("zh-TW", {
    month: "numeric",
    day: "numeric",
  }).format(date);
  const timeLabel = new Intl.DateTimeFormat("zh-TW", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
  return `${dateLabel} ${timeLabel}`;
}

export function getDayDistance(dateTime) {
  const target = parseLocalDate(dateTime);
  const today = new Date();
  target.setHours(12, 0, 0, 0);
  today.setHours(12, 0, 0, 0);
  return Math.round((target - today) / DAY_MS);
}

export function dueLabel(dateTime, status = "") {
  if (status === "已完成") return `完成於 ${formatDate(dateTime)}`;
  const distance = getDayDistance(dateTime);
  if (distance < 0) return `逾期 ${Math.abs(distance)} 天`;
  if (distance === 0) return `今天 ${dateTime.split("T")[1] ?? "23:59"}`;
  if (distance === 1) return "明天到期";
  return `${distance} 天後到期`;
}

export function remainingLabel(dateTime, status = "") {
  if (status === "已完成") return "已完成";
  const distance = getDayDistance(dateTime);
  if (distance < 0) return `已逾期 ${Math.abs(distance)} 天`;
  if (distance === 0) return "今天到期";
  return `剩餘 ${distance} 天`;
}

export function todayHeading() {
  return new Intl.DateTimeFormat("zh-TW", {
    month: "long",
    day: "numeric",
    weekday: "long",
  }).format(new Date());
}

export function greeting() {
  const hour = new Date().getHours();
  if (hour < 5) return "夜深了";
  if (hour < 11) return "早安";
  if (hour < 14) return "午安";
  if (hour < 18) return "下午好";
  return "晚上好";
}

export function combineDateTime(date, time = "23:59") {
  return `${date}T${time}`;
}
