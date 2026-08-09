import { localDateKey, parseLocalDate } from "../utils/date.js";

const TERMINAL_STATUSES = new Set(["completed", "cancelled", "archived"]);
const TYPE_TERMS = Object.freeze([
  { pattern: /(?:考試|測驗)/g, type: "exam", label: "考試" },
  { pattern: /作業/g, type: "assignment", label: "作業" },
  { pattern: /校務/g, type: "school-event", label: "校務" },
  { pattern: /提醒/g, type: "reminder", label: "提醒" },
  { pattern: /專案/g, type: "project-stage", label: "專案" },
  { pattern: /(?:上課|課程|(?:有哪(?:些)?|有什麼)課)/g, type: "course-session", label: "課程" },
]);

function atLocalNoon(value) {
  const date = value instanceof Date ? new Date(value.getTime()) : parseLocalDate(value);
  if (Number.isNaN(date.getTime())) return new Date(Number.NaN);
  date.setHours(12, 0, 0, 0);
  return date;
}

function offsetDate(reference, offset) {
  const date = atLocalNoon(reference);
  date.setDate(date.getDate() + offset);
  return localDateKey(date);
}

function monthLastDate(reference) {
  const date = atLocalNoon(reference);
  return localDateKey(new Date(date.getFullYear(), date.getMonth() + 1, 0, 12));
}

function weekRange(reference, next = false) {
  const date = atLocalNoon(reference);
  const mondayOffset = -((date.getDay() + 6) % 7) + (next ? 7 : 0);
  return {
    start: offsetDate(date, mondayOffset),
    end: offsetDate(date, mondayOffset + 6),
  };
}

function removePattern(text, pattern) {
  return text.replace(pattern, " ");
}

function canonicalSearchText(value) {
  return String(value ?? "")
    .normalize("NFKC")
    .toLocaleLowerCase("zh-Hant")
    .replace(/\s+/g, " ")
    .trim();
}

function removeCommandFillers(value) {
  return canonicalSearchText(value)
    .replace(
      /^(?:請\s*)?(?:幫我\s*)?(?:找|查看|顯示|列出|查詢)?\s*(?:所有|全部)?\s*的?\s*/,
      "",
    )
    .replace(/(?:最近|目前)/g, " ")
    .replace(/(?:有哪(?:些)?|有哪些|有什麼|是什麼|的事情|的事項)/g, " ")
    .replace(/(?:需要|必須|要)?(?:帶|攜帶)/g, " ")
    .replace(/^(?:需要|必須|要)(?=(?:上傳|繳交|提交|列印))/, "")
    .replace(/\s+/g, " ")
    .trim();
}

function effectiveDate(thing) {
  if (thing.type === "assignment" || thing.type === "project-stage") {
    return thing.due_date || thing.start_date || "";
  }
  return thing.start_date || thing.due_date || "";
}

function priorityRank(priority) {
  return {
    critical: 0,
    high: 1,
    normal: 2,
    low: 3,
  }[priority] ?? 2;
}

function typeLabel(type) {
  return {
    assignment: "作業",
    exam: "考試",
    "course-session": "課程",
    "school-event": "校務",
    reminder: "提醒",
    "personal-event": "個人行程",
    "project-stage": "專案",
    draft: "草稿",
    "inbox-item": "收件匣",
  }[type] ?? type;
}

function includesDate(date, range) {
  if (range.kind === "undated") return !date;
  if (range.kind === "overdue") return Boolean(date && date < range.start);
  if (!date) return false;
  return date >= range.start && date <= range.end;
}

function makeCourseMap(courses) {
  return new Map(
    (Array.isArray(courses) ? courses : [])
      .filter((course) => course && !course.deleted_at && course.id)
      .map((course) => [course.id, course]),
  );
}

/**
 * 將 Command Center 的短句轉成可組合的查詢條件。
 * 這不是另一套作業 Parser；它只辨識日期範圍、Thing 類型及剩餘全文搜尋。
 */
export function parseCommandQuery(input, {
  reference = new Date(),
} = {}) {
  const query = canonicalSearchText(input);
  let remainder = query;
  let dateRange = null;
  const appliedLabels = [];

  const dateRules = [
    {
      pattern: /無日期/g,
      build: () => ({ kind: "undated", start: "", end: "" }),
      label: "無日期",
    },
    {
      pattern: /逾期/g,
      build: () => ({
        kind: "overdue",
        start: localDateKey(reference),
        end: localDateKey(reference),
      }),
      label: "逾期",
    },
    {
      pattern: /下週/g,
      build: () => ({ kind: "range", ...weekRange(reference, true) }),
      label: "下週",
    },
    {
      pattern: /(?:本週|這週)/g,
      build: () => ({ kind: "range", ...weekRange(reference, false) }),
      label: "本週",
    },
    {
      pattern: /本月/g,
      build: () => ({
        kind: "range",
        start: `${localDateKey(reference).slice(0, 7)}-01`,
        end: monthLastDate(reference),
      }),
      label: "本月",
    },
    {
      pattern: /(?:三|3)\s*天內/g,
      build: () => ({
        kind: "range",
        start: localDateKey(reference),
        end: offsetDate(reference, 2),
      }),
      label: "三天內",
    },
    {
      pattern: /明天/g,
      build: () => {
        const date = offsetDate(reference, 1);
        return { kind: "range", start: date, end: date };
      },
      label: "明天",
    },
    {
      pattern: /今天/g,
      build: () => {
        const date = localDateKey(reference);
        return { kind: "range", start: date, end: date };
      },
      label: "今天",
    },
  ];

  for (const rule of dateRules) {
    if (!rule.pattern.test(remainder)) continue;
    rule.pattern.lastIndex = 0;
    dateRange = Object.freeze(rule.build());
    appliedLabels.push(rule.label);
    remainder = removePattern(remainder, rule.pattern);
    break;
  }

  let type = "";
  for (const term of TYPE_TERMS) {
    if (!term.pattern.test(remainder)) continue;
    term.pattern.lastIndex = 0;
    if (!type) {
      type = term.type;
      appliedLabels.push(term.label);
    }
    remainder = removePattern(remainder, term.pattern);
  }

  const text = removeCommandFillers(remainder);
  return Object.freeze({
    query,
    text,
    type,
    dateRange,
    appliedLabels: Object.freeze(appliedLabels),
  });
}

/**
 * 對 canonical Things 做唯讀篩選；回傳陣列中的項目保持原始物件參照。
 */
export function selectCommandResults(things, queryInput, {
  courses = [],
  itemBlocks = [],
  reference = new Date(),
  includeTerminal = true,
  limit = 100,
} = {}) {
  const query = typeof queryInput === "object" && queryInput?.query != null
    ? queryInput
    : parseCommandQuery(queryInput, { reference });
  const courseMap = makeCourseMap(courses);
  const blocksByThing = new Map();
  (Array.isArray(itemBlocks) ? itemBlocks : []).forEach((block) => {
    if (!block?.thing_id || block.deleted_at) return;
    const values = blocksByThing.get(block.thing_id) ?? [];
    values.push(block.content);
    blocksByThing.set(block.thing_id, values);
  });
  const today = localDateKey(reference);
  const unique = new Map();

  for (const thing of Array.isArray(things) ? things : []) {
    if (!thing?.id || thing.deleted_at) continue;
    if (!includeTerminal && TERMINAL_STATUSES.has(thing.status)) continue;
    if (query.type && thing.type !== query.type) continue;

    const date = effectiveDate(thing);
    if (query.dateRange) {
      if (!includesDate(date, query.dateRange)) continue;
      if (
        query.dateRange.kind === "overdue"
        && TERMINAL_STATUSES.has(thing.status)
      ) continue;
    }

    if (query.text) {
      const course = courseMap.get(thing.course_id);
      const haystack = canonicalSearchText([
        thing.title,
        thing.notes,
        thing.location,
        thing.source_text,
        ...(blocksByThing.get(thing.id) ?? []),
        typeLabel(thing.type),
        course?.name,
        course?.teacher,
      ].filter(Boolean).join(" "));
      const searchTerms = [query.text];
      if (query.text.length > 1 && query.text.endsWith("課")) {
        searchTerms.push(query.text.slice(0, -1));
      }
      if (!searchTerms.some((term) => haystack.includes(term))) continue;
    }
    if (!unique.has(thing.id)) unique.set(thing.id, thing);
  }

  const matches = [...unique.values()]
    .sort((left, right) => {
      const leftDate = effectiveDate(left) || "9999-12-31";
      const rightDate = effectiveDate(right) || "9999-12-31";
      const leftOverdue = leftDate < today && !TERMINAL_STATUSES.has(left.status);
      const rightOverdue = rightDate < today && !TERMINAL_STATUSES.has(right.status);
      return Number(rightOverdue) - Number(leftOverdue)
        || leftDate.localeCompare(rightDate)
        || priorityRank(left.priority) - priorityRank(right.priority)
        || String(left.title).localeCompare(String(right.title), "zh-Hant")
        || String(left.id).localeCompare(String(right.id));
    });
  const items = matches.slice(0, Math.max(0, Number(limit) || 0));

  return Object.freeze({
    query,
    items: Object.freeze(items),
    total: matches.length,
    emptyReason: matches.length
      ? ""
      : query.query
        ? "沒有符合這個查詢的內容"
        : "目前沒有可搜尋的內容",
  });
}

export function thingDateForCommandCenter(thing) {
  return effectiveDate(thing);
}
