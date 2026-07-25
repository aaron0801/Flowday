import { CATEGORY_LABELS, SOURCE_METADATA } from "./constants.js";

function addDays(dateKey, amount) {
  const [year, month, day] = String(dateKey).split("-").map(Number);
  const date = new Date(year, month - 1, day, 12);
  date.setDate(date.getDate() + amount);
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}

function icsDate(dateKey) {
  return String(dateKey).replaceAll("-", "");
}

function icsTimestamp(value = new Date()) {
  return value.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

function escapeIcsText(value) {
  return String(value ?? "")
    .replaceAll("\\", "\\\\")
    .replace(/\r?\n/g, "\\n")
    .replaceAll(",", "\\,")
    .replaceAll(";", "\\;");
}

function foldLine(line) {
  const chunks = [];
  let chunk = "";
  let bytes = 0;
  for (const character of line) {
    const size = new TextEncoder().encode(character).length;
    if (bytes + size > 73 && chunk) {
      chunks.push(chunk);
      chunk = ` ${character}`;
      bytes = 1 + size;
    } else {
      chunk += character;
      bytes += size;
    }
  }
  if (chunk) chunks.push(chunk);
  return chunks.join("\r\n");
}

function alarmLines(offset) {
  const trigger = Number(offset) === 0 ? "-PT0M" : `-P${Number(offset)}D`;
  return [
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    `TRIGGER:${trigger}`,
    "DESCRIPTION:Flowday 校務行事曆提醒",
    "END:VALARM",
  ];
}

export function stableSchoolCalendarUid(event) {
  return `${event.id}@flowday.local`;
}

export function schoolCalendarEventToIcsLines(event, {
  dtstamp = new Date(),
} = {}) {
  const description = [
    "Flowday 校務行事曆",
    `事件分類：${CATEGORY_LABELS[event.category] ?? event.category}`,
    `官方資料來源：${event.sourceUrl || SOURCE_METADATA.sourceUrl}`,
    `官方更新日期：${event.sourceUpdatedAt || SOURCE_METADATA.sourceUpdatedAt}`,
  ].join("\n");
  return [
    "BEGIN:VEVENT",
    `UID:${stableSchoolCalendarUid(event)}`,
    `DTSTAMP:${icsTimestamp(dtstamp)}`,
    `DTSTART;VALUE=DATE:${icsDate(event.startDate)}`,
    `DTEND;VALUE=DATE:${icsDate(addDays(event.endDate, 1))}`,
    `SUMMARY:${escapeIcsText(event.title)}`,
    `DESCRIPTION:${escapeIcsText(description)}`,
    `CATEGORIES:${escapeIcsText(CATEGORY_LABELS[event.category] ?? event.category)}`,
    `URL:${escapeIcsText(event.sourceUrl || SOURCE_METADATA.sourceUrl)}`,
    ...(event.remindersEnabled === false
      ? []
      : (event.reminderPreset ?? []).flatMap((offset) => alarmLines(offset))),
    "END:VEVENT",
  ];
}

export function buildSchoolCalendarIcs(events = [], {
  name = "Flowday 南臺科技大學校務行事曆",
  dtstamp = new Date(),
} = {}) {
  const unique = new Map(events.map((event) => [event.id, event]));
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Flowday//STUST School Calendar//ZH-TW",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeIcsText(name)}`,
    ...[...unique.values()].flatMap((event) => schoolCalendarEventToIcsLines(event, { dtstamp })),
    "END:VCALENDAR",
  ];
  return `${lines.map(foldLine).join("\r\n")}\r\n`;
}

export function downloadSchoolCalendarIcs(events, {
  filename = "flowday-stust-115.ics",
  documentObject = globalThis.document,
  urlObject = globalThis.URL,
} = {}) {
  if (
    typeof Blob === "undefined"
    || !documentObject?.createElement
    || typeof urlObject?.createObjectURL !== "function"
  ) {
    return {
      ok: false,
      reason: "download-unsupported",
      content: buildSchoolCalendarIcs(events),
    };
  }
  const content = buildSchoolCalendarIcs(events);
  const blob = new Blob([content], { type: "text/calendar;charset=utf-8" });
  const url = urlObject.createObjectURL(blob);
  const link = documentObject.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener";
  documentObject.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => urlObject.revokeObjectURL(url), 1000);
  return { ok: true, content };
}

export const __icsInternals = Object.freeze({
  addDays,
  icsDate,
  escapeIcsText,
  foldLine,
});
