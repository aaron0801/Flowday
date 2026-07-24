import { localDateKey } from "../utils/date.js";

const WEEKDAYS = {
  日: 0,
  天: 0,
  一: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
};

const taskVerbs = ["製作", "完成", "拍攝", "撰寫", "整理", "準備", "購買", "列印", "上傳", "練習"];
const deliveryWords = ["繳交", "上傳", "需附", "提供", "包含", "交件"];
const requirementWords = ["不得", "不超過", "至少", "格式", "尺寸", "字數", "檔名", "比例"];
const gradingWords = ["評分", "配分", "評分重點", "評量"];

function field(value, confidence, sourceText = "", needsConfirmation = false) {
  return { value, confidence, sourceText, needsConfirmation };
}

function dateAtOffset(reference, offset) {
  const date = new Date(reference.getFullYear(), reference.getMonth(), reference.getDate(), 12);
  date.setDate(date.getDate() + offset);
  return localDateKey(date);
}

function validDateKey(year, month, day) {
  const date = new Date(year, month - 1, day, 12);
  if (
    date.getFullYear() !== year
    || date.getMonth() !== month - 1
    || date.getDate() !== day
  ) return "";
  return localDateKey(date);
}

function nextWeekday(reference, weekday, weekMode = "") {
  const date = new Date(reference.getFullYear(), reference.getMonth(), reference.getDate(), 12);
  const current = date.getDay();
  let offset;
  if (weekMode === "下週") {
    const daysToNextMonday = ((8 - current) % 7) || 7;
    offset = daysToNextMonday + ((weekday + 6) % 7);
  } else if (weekMode === "本週") {
    const daysFromMonday = (current + 6) % 7;
    offset = -daysFromMonday + ((weekday + 6) % 7);
  } else {
    offset = (weekday - current + 7) % 7;
  }
  date.setDate(date.getDate() + offset);
  return localDateKey(date);
}

function addCandidate(candidates, value, sourceText, confidence = 0.9, needsConfirmation = false) {
  if (!value || candidates.some((candidate) => candidate.value === value)) return;
  candidates.push({ value, sourceText, confidence, needsConfirmation });
}

function parseDate(text, reference) {
  const candidates = [];
  const relatives = [
    ["後天", 2],
    ["明天", 1],
    ["今天", 0],
  ];
  relatives.forEach(([token, offset]) => {
    if (text.includes(token)) addCandidate(candidates, dateAtOffset(reference, offset), token, 0.98);
  });

  for (const match of text.matchAll(/(下週|本週)?(?:星期|週)([一二三四五六日天])(?:前|以前)?/g)) {
    addCandidate(
      candidates,
      nextWeekday(reference, WEEKDAYS[match[2]], match[1] ?? ""),
      match[0],
      match[1] ? 0.93 : 0.88,
    );
  }

  for (const match of text.matchAll(/民國\s*(\d{2,3})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日?/g)) {
    addCandidate(
      candidates,
      validDateKey(Number(match[1]) + 1911, Number(match[2]), Number(match[3])),
      match[0],
      0.99,
    );
  }

  for (const match of text.matchAll(/(?<!民國\s)(\d{4})[年/-](\d{1,2})[月/-](\d{1,2})日?/g)) {
    addCandidate(
      candidates,
      validDateKey(Number(match[1]), Number(match[2]), Number(match[3])),
      match[0],
      0.99,
    );
  }

  for (const match of text.matchAll(/(?<!\d)(\d{1,2})\s*(?:\/|月)\s*(\d{1,2})\s*日?/g)) {
    let year = reference.getFullYear();
    let value = validDateKey(year, Number(match[1]), Number(match[2]));
    if (value && value < localDateKey(reference)) {
      value = validDateKey(year + 1, Number(match[1]), Number(match[2]));
    }
    addCandidate(candidates, value, match[0], 0.9);
  }

  if (/月底前?/.test(text)) {
    const end = new Date(reference.getFullYear(), reference.getMonth() + 1, 0, 12);
    addCandidate(candidates, localDateKey(end), text.match(/月底前?/)?.[0] ?? "月底", 0.9);
  }

  const classDeadline = text.match(/(?:下週)?上課前/);
  const unresolvedClassDeadline = Boolean(classDeadline);
  const multiple = candidates.length > 1;
  if (!candidates.length) {
    return field("", 0, classDeadline?.[0] ?? "", true);
  }
  return field(
    candidates[0].value,
    candidates[0].confidence,
    candidates.map((candidate) => candidate.sourceText).join("、"),
    multiple || unresolvedClassDeadline || candidates[0].needsConfirmation,
  );
}

function normalizeHour(hour, period) {
  let value = Number(hour);
  if (["下午", "晚上"].includes(period) && value < 12) value += 12;
  if (period === "上午" && value === 12) value = 0;
  return value;
}

function parseTime(text) {
  const candidates = [];
  const add = (hour, minute, source, confidence = 0.95) => {
    if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return;
    const value = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
    if (!candidates.some((candidate) => candidate.value === value)) {
      candidates.push({ value, source, confidence });
    }
  };

  for (const match of text.matchAll(/(上午|下午|晚上)?\s*(\d{1,2})\s*(?::|：)\s*(\d{2})/g)) {
    const following = text.slice(match.index + match[0].length, match.index + match[0].length + 6);
    if (!match[1] && /^\s*(?:模型|比例|縮尺)/.test(following)) continue;
    add(normalizeHour(match[2], match[1]), Number(match[3]), match[0]);
  }
  for (const match of text.matchAll(/(上午|下午|晚上)\s*(\d{1,2})\s*點(?:\s*(\d{1,2})\s*分)?/g)) {
    add(normalizeHour(match[2], match[1]), Number(match[3] ?? 0), match[0]);
  }
  if (text.includes("中午")) add(12, 0, "中午", 0.9);

  if (!candidates.length) return field("", 0, "", false);
  return field(
    candidates[0].value,
    candidates[0].confidence,
    candidates.map((candidate) => candidate.source).join("、"),
    candidates.length > 1,
  );
}

function cleanLine(line) {
  return line
    .replace(/^[\s\-–—•●▪︎◦*＊\d.、()（）]+/, "")
    .replace(/\s+/g, " ")
    .trim();
}

function unique(items) {
  return [...new Set(items.filter(Boolean))];
}

function listField(lines, words, confidence = 0.82) {
  const matches = unique(
    lines
      .filter((line) => words.some((word) => line.includes(word)))
      .map(cleanLine),
  );
  return field(matches, matches.length ? confidence : 0, matches.join("\n"), false);
}

function isDeadlineOnlyDelivery(line) {
  if (!/(?:繳交|交件)/.test(line)) return false;
  const remainder = line
    .replace(/(?:今天|明天|後天|本週|下週|星期|週|[一二三四五六日天]|月底|上課前)/g, "")
    .replace(/(?:上午|下午|晚上|中午)?\s*\d{1,4}(?:[年/月日:：\-\s]\d{1,4})*/g, "")
    .replace(/(?:以前|前|截止|繳交|交件|日期|時間|[，,。.!！])/g, "")
    .trim();
  return remainder.length < 2;
}

function parseTitle(lines) {
  const candidate = lines
    .map(cleanLine)
    .map((line) => line.replace(/^(?:作業|主旨|題目)\s*[:：]\s*/, ""))
    .find((line) =>
      line
      && line.length <= 80
      && !/^(?:截止|繳交|上傳|時間|日期|老師要求|評分|備註)\s*[:：]/.test(line),
    );
  return candidate
    ? field(candidate.slice(0, 80), 0.72, candidate, true)
    : field("", 0, "", true);
}

function parseCourse(text, courses) {
  const matches = courses.filter((course) => text.includes(course.name));
  if (matches.length === 1) return field(matches[0].id, 0.98, matches[0].name, false);
  return field("", 0, matches.map((course) => course.name).join("、"), true);
}

export function parseAssignmentText(source, { reference = new Date(), courses = [] } = {}) {
  const original = String(source ?? "");
  const truncated = original.length > 5000;
  const text = original.slice(0, 5000).replace(/\r\n?/g, "\n").trim();
  const searchableText = text.replaceAll("／", "/");
  const lines = text.split("\n").map((line) => line.trim()).filter(Boolean);
  const gradingCriteria = listField(lines, gradingWords);
  const gradingLines = new Set(gradingCriteria.value);
  const subtasks = listField(
    lines.filter((line) => !gradingLines.has(cleanLine(line)) && !/完成(?:度|率)/.test(line)),
    taskVerbs,
  );
  const deliverables = listField(
    lines.filter((line) => !isDeadlineOnlyDelivery(line)),
    deliveryWords,
  );
  const requirements = listField(
    lines.filter((line) => !gradingLines.has(cleanLine(line))),
    requirementWords,
  );
  const classified = new Set([
    ...subtasks.value,
    ...deliverables.value,
    ...requirements.value,
    ...gradingCriteria.value,
  ]);
  const notes = unique(
    lines
      .map(cleanLine)
      .filter((line) => line && !classified.has(line))
      .slice(1),
  );

  return {
    originalText: text,
    truncated,
    title: parseTitle(lines),
    courseId: parseCourse(searchableText, courses),
    dueDate: parseDate(searchableText, reference),
    dueTime: parseTime(searchableText),
    subtasks,
    deliverables,
    teacherRequirements: requirements,
    gradingCriteria,
    notes: field(notes.join("\n"), notes.length ? 0.55 : 0, notes.join("\n"), true),
  };
}
