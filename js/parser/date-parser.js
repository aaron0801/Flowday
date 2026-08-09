import { localDateKey } from "../utils/date.js";
import { WEEKDAYS } from "./dictionaries.js";
import { makeEntity } from "./entity-normalizer.js";

const ENGLISH_MONTHS = Object.freeze({
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
});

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
  const shortBefore = text.slice(Math.max(0, start - 28), start);
  const shortAfter = text.slice(end, end + 36);
  const explicitlyOld = /(?:舊日期|原本|原截止|原定)\s*$/.test(shortBefore)
    || (/(?:截止|日期)?從\s*$/.test(shortBefore)
      && /^\s*(?:更正|改為|改到|延至)/.test(shortAfter))
    || /^(?:\s*前(?:交|繳交))?[^\d]{0,16}(?:更正|改為|改到)/.test(shortAfter)
    || /^\s*(?:作廢|不算|無效)/.test(shortAfter);
  if (explicitlyOld) return "oldDate";

  const beforeText = text.slice(0, start);
  const afterText = text.slice(end);
  const boundaryBefore = Math.max(
    beforeText.lastIndexOf("。"),
    beforeText.lastIndexOf("；"),
    beforeText.lastIndexOf(";"),
    beforeText.lastIndexOf("，"),
    beforeText.lastIndexOf(","),
    beforeText.lastIndexOf("\n"),
  );
  const boundaryOffsets = ["。", "；", ";", "，", ",", "\n"]
    .map((marker) => afterText.indexOf(marker))
    .filter((index) => index >= 0);
  const boundaryAfter = boundaryOffsets.length ? Math.min(...boundaryOffsets) : afterText.length;
  const context = text.slice(boundaryBefore + 1, end + boundaryAfter);
  if (/(?:公布|公告|發布|發佈|出題)/.test(context)) return "announcementDate";
  if (/(?:截止|繳交|交件|上傳|完成|以前|之前|前|\bDue\b|\bUpload\b)/i.test(context)) return "dueDate";
  if (/(?:討論|初稿|草圖)/.test(context)) return "discussionDate";
  if (/(?:講評|評圖|評量)/.test(context)) return "critiqueDate";
  if (/(?:上課|課堂|課程日期)/.test(context) && !/(?:上課前|課前)/.test(context)) return "classDate";
  return "unknown";
}

function isNegatedDate(text, start) {
  const before = text.slice(Math.max(0, start - 8), start);
  return /(?:不是|並非|非|不要算|不算)\s*$/.test(before);
}

function declaredWeekdayAfter(text, end) {
  const match = text.slice(end, end + 10).match(/^\s*(?:星期|週)([一二三四五六日天])/);
  return match ? WEEKDAYS[match[1]] : null;
}

function collectDateCandidates(text, reference) {
  const values = [];
  const add = (match, value, confidence = "high", needsConfirmation = false) => {
    if (!value || isNegatedDate(text, match.index)) return;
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
  const englishRelativeOffsets = new Map([
    ["today", 0],
    ["tomorrow", 1],
  ]);
  for (const match of text.matchAll(/\b(?:today|tomorrow)\b/gi)) {
    add(match, dateAt(reference, englishRelativeOffsets.get(match[0].toLowerCase())), "high");
  }

  for (const match of text.matchAll(/((?:下下週|下週|本週|這週)(?:星期)?|星期|週)([一二三四五六日天])/g)) {
    const before = text.slice(Math.max(0, match.index - 18), match.index);
    if (/(?:\d{4}\s*[年/-]\s*)?\d{1,2}\s*(?:[月/-])\s*\d{1,2}\s*日?\s*$/.test(before)) continue;
    const mode = ["下下週", "下週", "本週", "這週"].find((value) => match[1].startsWith(value)) ?? "";
    add(match, weekdayDate(reference, WEEKDAYS[match[2]], mode), mode ? "high" : "medium");
  }

  for (const match of text.matchAll(/民國\s*(\d{2,3})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日?/g)) {
    add(match, validDate(Number(match[1]) + 1911, Number(match[2]), Number(match[3])), "high");
  }

  for (const match of text.matchAll(/(?<!民國\s)(\d{4})\s*[年/-]\s*(\d{1,2})\s*[月/-]\s*(\d{1,2})\s*日?/g)) {
    const value = validDate(Number(match[1]), Number(match[2]), Number(match[3]));
    add(match, value, "high");
    const declaredWeekday = declaredWeekdayAfter(text, match.index + match[0].length);
    const date = value ? new Date(`${value}T12:00:00`) : null;
    const candidate = values.find((item) => item.sourceStart === match.index && item.value === value);
    if (candidate && declaredWeekday !== null) {
      candidate.declaredWeekday = declaredWeekday;
      candidate.weekdayMatches = date?.getDay() === declaredWeekday;
    }
  }

  for (const match of text.matchAll(/(?<![\d年])(\d{1,2})\s*(?:\/|-|月)\s*(\d{1,2})\s*日?/g)) {
    const before = text.slice(Math.max(0, match.index - 5), match.index);
    if (/民國\s*\d{2,3}\s*年\s*$/.test(before)) continue;
    if (values.some((item) => match.index >= item.sourceStart && match.index < item.sourceEnd)) continue;
    const value = validDate(reference.getFullYear(), Number(match[1]), Number(match[2]));
    add(match, value, "medium", true);
    const declaredWeekday = declaredWeekdayAfter(text, match.index + match[0].length);
    const date = value ? new Date(`${value}T12:00:00`) : null;
    const candidate = values.find((item) => item.sourceStart === match.index && item.value === value);
    if (candidate && declaredWeekday !== null) {
      candidate.declaredWeekday = declaredWeekday;
      candidate.weekdayMatches = date?.getDay() === declaredWeekday;
    }
  }

  for (const match of text.matchAll(/\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(\d{1,2})(?:\s*,\s*(\d{4}))?\b/gi)) {
    const month = ENGLISH_MONTHS[match[1].toLowerCase()];
    const year = match[3] ? Number(match[3]) : reference.getFullYear();
    add(match, validDate(year, month, Number(match[2])), match[3] ? "high" : "medium", !match[3]);
  }

  for (const match of text.matchAll(/(下個)?(?:本)?月底(?:前|以前)?/g)) {
    const monthOffset = match[1] ? 2 : 1;
    const end = new Date(reference.getFullYear(), reference.getMonth() + monthOffset, 0, 12);
    add(match, localDateKey(end), "medium", true);
  }
  const sorted = values.sort((a, b) => a.sourceStart - b.sourceStart);
  const unique = [];
  for (const candidate of sorted) {
    const existing = unique.find((item) =>
      item.value === candidate.value && item.role === candidate.role);
    if (!existing) {
      unique.push({ ...candidate, sourceTexts: [candidate.sourceText] });
      continue;
    }
    existing.sourceTexts.push(candidate.sourceText);
    existing.needsConfirmation = existing.needsConfirmation || candidate.needsConfirmation;
    if (existing.weekdayMatches === undefined && candidate.weekdayMatches !== undefined) {
      existing.weekdayMatches = candidate.weekdayMatches;
      existing.declaredWeekday = candidate.declaredWeekday;
    }
  }
  return unique;
}

function invalidDateSource(text) {
  for (const match of text.matchAll(/(?<!民國\s)(\d{4})\s*[年\/-]\s*(\d{1,2})\s*[月\/-]\s*(\d{1,2})\s*日?/g)) {
    if (!validDate(Number(match[1]), Number(match[2]), Number(match[3]))) return match[0];
  }
  for (const match of text.matchAll(/民國\s*(\d{2,3})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日?/g)) {
    if (!validDate(Number(match[1]) + 1911, Number(match[2]), Number(match[3]))) return match[0];
  }
  return "";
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
  const invalidSource = invalidDateSource(text);
  const unresolvedClass = text.match(/(?:下次|下週)?上課前(?:一天)?/);
  const explicitDue = candidates.filter((candidate) => candidate.role === "dueDate");
  const unknown = candidates.filter((candidate) => candidate.role === "unknown");
  const dueCandidates = explicitDue.length ? explicitDue : unknown;
  const selected = dueCandidates.at(-1);
  const warnings = [];

  if (invalidSource) {
    warnings.push({
      code: "invalid-date",
      message: `公告中的日期「${invalidSource}」無效，請重新確認。`,
      severity: "warning",
    });
  }

  const weekdayMismatch = candidates.find((candidate) => candidate.weekdayMatches === false);
  if (weekdayMismatch) {
    warnings.push({
      code: "weekday-mismatch",
      message: "公告中的日期與星期不一致，請確認截止日期。",
      severity: "warning",
    });
  }

  if (unresolvedClass) {
    warnings.push({
      code: "class-date-unavailable",
      message: "無法判斷上課日期，請自行選擇截止日期。",
      severity: "warning",
    });
  } else if (!selected) {
    warnings.push({ code: "missing-due-date", message: "沒有找到截止日期。", severity: "warning" });
  }

  if (candidates.length > 1) {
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
  const invalidSources = [];
  const add = (match, hour, minute, needsConfirmation = false) => {
    if (hour < 0 || hour > 23 || minute < 0 || minute > 59) {
      invalidSources.push(match[0]);
      return;
    }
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
    if (!match[1] && /^\s*(?:AM|PM)\b/i.test(after)) continue;
    if (!match[1] && /^(?:模型|比例|縮尺)/.test(after.trim())) continue;
    add(match, normalizeHour(match[2], match[1]), Number(match[3]));
  }
  for (const match of text.matchAll(/\b(\d{1,2})\s*:\s*(\d{2})\s*(AM|PM)\b/gi)) {
    const period = match[3].toUpperCase();
    let hour = Number(match[1]);
    if (period === "PM" && hour < 12) hour += 12;
    if (period === "AM" && hour === 12) hour = 0;
    add(match, hour, Number(match[2]));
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
      warnings: invalidSources.length
        ? [{
            code: "invalid-time",
            message: `公告中的時間「${invalidSources[0]}」無效，請重新確認。`,
            severity: "warning",
          }]
        : [],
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
    warnings: [
      ...(candidates.length > 1
        ? [{ code: "multiple-times", message: "找到多個可能時間，請確認截止時間。", severity: "warning" }]
        : []),
      ...(invalidSources.length
        ? [{
            code: "invalid-time",
            message: `公告中的時間「${invalidSources[0]}」無效，請重新確認。`,
            severity: "warning",
          }]
        : []),
    ],
  };
}
