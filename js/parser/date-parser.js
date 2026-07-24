import { localDateKey } from "../utils/date.js";
import { WEEKDAYS } from "./dictionaries.js";
import { makeEntity } from "./entity-normalizer.js";

function dateAt(reference, offset = 0) {
  const date = new Date(reference.getFullYear(), reference.getMonth(), reference.getDate(), 12);
  date.setDate(date.getDate() + offset);
  return localDateKey(date);
}

function validDate(year, month, day) {
  const date = new Date(year, month - 1, day, 12);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return "";
  return localDateKey(date);
}

function weekdayDate(reference, weekday, mode = "") {
  const date = new Date(reference.getFullYear(), reference.getMonth(), reference.getDate(), 12);
  const current = date.getDay();
  const mondayIndex = (weekday + 6) % 7;
  const currentMondayIndex = (current + 6) % 7;
  let offset = mondayIndex - currentMondayIndex;
  if (mode === "下週") offset += 7;
  if (mode === "下下週") offset += 14;
  if (!["本週", "這週", "下週", "下下週"].includes(mode) && offset < 0) offset += 7;
  date.setDate(date.getDate() + offset);
  return localDateKey(date);
}

function roleFor(text, start, end) {
  const before = text.slice(Math.max(0, start - 12), start);
  const after = text.slice(end, Math.min(text.length, end + 16));
  const context = `${before}${text.slice(start, end)}${after}`;
  if (/(?:公布|公告|發布|發佈|出題)/.test(context)) return "announcementDate";
  if (/(?:上課|課堂|課程日期)/.test(context) && !/(?:上課前|課前)/.test(context)) return "classDate";
  if (/(?:截止|繳交|交件|上傳|完成|以前|之前|前)/.test(context)) return "dueDate";
  return "unknown";
}

function collectDateCandidates(text, reference) {
  const values = [];
  const add = (match, value, confidence = "high", needsConfirmation = false) => {
    if (!value) return;
    const sourceStart = match.index;
    const sourceEnd = match.index + match[0].length;
    if (values.some((item) => item.value === value && item.sourceStart === sourceStart)) return;
    values.push({
      value,
      sourceText: match[0],
      sourceStart,
      sourceEnd,
      confidence,
      needsConfirmation,
      role: roleFor(text, sourceStart, sourceEnd),
    });
  };

  const relativeOffsets = new Map([
    ["大後天", 3],
    ["後天", 2],
    ["明天", 1],
    ["今天", 0],
  ]);
  for (const match of text.matchAll(/大後天|後天|明天|今天/g)) {
    add(match, dateAt(reference, relativeOffsets.get(match[0])), "high");
  }

  for (const match of text.matchAll(/((?:下下週|下週|本週|這週)(?:星期)?|星期|週)([一二三四五六日天])/g)) {
    const mode = ["下下週", "下週", "本週", "這週"].find((value) => match[1].startsWith(value)) ?? "";
    add(match, weekdayDate(reference, WEEKDAYS[match[2]], mode), mode ? "high" : "medium");
  }

  for (const match of text.matchAll(/民國\s*(\d{2,3})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日?/g)) {
    add(match, validDate(Number(match[1]) + 1911, Number(match[2]), Number(match[3])), "high");
  }

  for (const match of text.matchAll(/(?<!民國\s)(\d{4})[年/-](\d{1,2})[月/-](\d{1,2})日?/g)) {
    add(match, validDate(Number(match[1]), Number(match[2]), Number(match[3])), "high");
  }

  for (const match of text.matchAll(/(?<![\d年])(\d{1,2})\s*(?:\/|-|月)\s*(\d{1,2})\s*日?/g)) {
    const before = text.slice(Math.max(0, match.index - 5), match.index);
    if (/民國\s*\d{2,3}\s*年\s*$/.test(before)) continue;
    add(match, validDate(reference.getFullYear(), Number(match[1]), Number(match[2])), "medium", true);
  }

  for (const match of text.matchAll(/(下個)?(?:本)?月底(?:前|以前)?/g)) {
    const monthOffset = match[1] ? 2 : 1;
    const end = new Date(reference.getFullYear(), reference.getMonth() + monthOffset, 0, 12);
    add(match, localDateKey(end), "medium", true);
  }
  return values.sort((a, b) => a.sourceStart - b.sourceStart);
}

function emptyEntity(category, sourceText = "") {
  return makeEntity({
    id: `${category}-empty`,
    value: "",
    normalizedValue: "",
    sourceText,
    sourceStart: sourceText ? 0 : -1,
    sourceEnd: sourceText.length || -1,
    confidence: "low",
    needsConfirmation: true,
    category,
  });
}

export function parseDateEntities(text, reference = new Date()) {
  const candidates = collectDateCandidates(text, reference);
  const unresolvedClass = text.match(/(?:下次|下週)?上課前(?:一天)?/);
  const explicitDue = candidates.filter((candidate) => candidate.role === "dueDate");
  const unknown = candidates.filter((candidate) => candidate.role === "unknown");
  const dueCandidates = explicitDue.length ? explicitDue : unknown;
  const selected = dueCandidates.at(-1);
  const warnings = [];

  if (unresolvedClass && !selected) {
    warnings.push({
      code: "class-date-unavailable",
      message: "無法判斷上課日期，請自行選擇截止日期。",
      severity: "warning",
    });
  } else if (!selected) {
    warnings.push({ code: "missing-due-date", message: "沒有找到截止日期。", severity: "warning" });
  }

  if (dueCandidates.length > 1 || (candidates.length > 1 && !explicitDue.length)) {
    warnings.push({
      code: "multiple-dates",
      message: `找到 ${candidates.length} 個可能日期，請確認截止日期。`,
      severity: "warning",
    });
  }

  if (selected?.value && selected.value < localDateKey(reference)) {
    warnings.push({
      code: "past-date",
      message: "這個日期已經過期，請確認日期或年份。",
      severity: "warning",
    });
  }

  const dueDate = selected
    ? makeEntity({
        id: "due-date-1",
        ...selected,
        normalizedValue: selected.value,
        needsConfirmation:
          selected.needsConfirmation
          || dueCandidates.length > 1
          || selected.value < localDateKey(reference)
          || Boolean(unresolvedClass),
        category: "dueDate",
      })
    : emptyEntity("dueDate", unresolvedClass?.[0] ?? "");

  const secondaryDates = candidates
    .filter((candidate) => candidate !== selected)
    .map((candidate, index) => makeEntity({
      id: `secondary-date-${index + 1}`,
      ...candidate,
      normalizedValue: candidate.value,
      needsConfirmation: candidate.role === "unknown",
      category: candidate.role,
    }));

  return { dueDate, secondaryDates, warnings, candidates };
}

function normalizeHour(hour, period) {
  let value = Number(hour);
  if (["下午", "晚上"].includes(period) && value < 12) value += 12;
  if (["上午", "凌晨"].includes(period) && value === 12) value = 0;
  return value;
}

export function parseTimeEntity(text) {
  const candidates = [];
  const add = (match, hour, minute, needsConfirmation = false) => {
    if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return;
    const value = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
    if (candidates.some((candidate) => candidate.value === value && candidate.sourceStart === match.index)) return;
    candidates.push({
      value,
      sourceText: match[0],
      sourceStart: match.index,
      sourceEnd: match.index + match[0].length,
      needsConfirmation,
    });
  };

  for (const match of text.matchAll(/(上午|下午|晚上|凌晨)?\s*(\d{1,2})\s*:\s*(\d{2})/g)) {
    const after = text.slice(match.index + match[0].length, match.index + match[0].length + 4);
    if (!match[1] && /^(?:模型|比例|縮尺)/.test(after.trim())) continue;
    add(match, normalizeHour(match[2], match[1]), Number(match[3]));
  }
  for (const match of text.matchAll(/(上午|下午|晚上|凌晨)\s*(\d{1,2})\s*點(?:\s*(\d{1,2})\s*分)?/g)) {
    add(match, normalizeHour(match[2], match[1]), Number(match[3] ?? 0), match[1] === "晚上" && Number(match[2]) === 12);
  }
  for (const match of text.matchAll(/中午/g)) add(match, 12, 0);

  if (!candidates.length) {
    return {
      dueTime: makeEntity({
        id: "due-time-empty",
        value: "",
        normalizedValue: "",
        confidence: "low",
        needsConfirmation: false,
        category: "dueTime",
      }),
      warnings: [],
    };
  }
  const selected = candidates.at(-1);
  return {
    dueTime: makeEntity({
      id: "due-time-1",
      ...selected,
      normalizedValue: selected.value,
      confidence: candidates.length > 1 ? "medium" : "high",
      needsConfirmation: selected.needsConfirmation || candidates.length > 1,
      category: "dueTime",
    }),
    warnings: candidates.length > 1
      ? [{ code: "multiple-times", message: "找到多個可能時間，請確認截止時間。", severity: "warning" }]
      : [],
  };
}
