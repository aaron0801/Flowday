import {
  courseWeekNumber,
  normalizeCourseOccurrenceException,
  normalizeCourseScheduleRule,
  normalizeLocalDateKey,
} from "./schedule-domain.js";
import {
  detectCourseImportCapability,
  firstIcsProperty,
  parseDelimitedCourseRows,
  parseIcsCourseEvents,
} from "./import-parsers.js";

const HEADER_ALIASES = Object.freeze({
  course_id: ["course_id", "course id", "courseid", "課程id", "課程 ID"],
  course_name: ["course", "course_name", "course name", "課程", "課程名稱", "科目"],
  semester_id: ["semester_id", "semester id", "semesterid", "學期id", "學期 ID"],
  semester_name: ["semester", "semester_name", "semester name", "學期", "學期名稱"],
  weekday: ["weekday", "day", "week day", "星期", "上課日"],
  start_time: ["start_time", "start time", "start", "開始時間", "上課時間"],
  end_time: ["end_time", "end time", "end", "結束時間", "下課時間"],
  week_pattern: ["week_pattern", "week pattern", "pattern", "週別", "週次規則", "單雙週"],
  week_numbers: ["week_numbers", "week numbers", "weeks", "指定週", "指定週次"],
  valid_from: ["valid_from", "valid from", "from", "開始日期", "生效日期"],
  valid_until: ["valid_until", "valid until", "until", "結束日期", "失效日期"],
  location: ["location", "room", "classroom", "教室", "地點"],
  online_url: ["online_url", "online url", "url", "link", "線上連結", "課程連結"],
});

const REQUIRED_HEADERS = Object.freeze(["weekday", "start_time", "end_time"]);
const RULE_IDENTITY_FIELDS = Object.freeze([
  "course_id",
  "semester_id",
  "weekday",
  "start_time",
  "end_time",
  "week_pattern",
  "week_numbers",
  "valid_from",
  "valid_until",
]);
const RULE_CONTENT_FIELDS = Object.freeze([
  ...RULE_IDENTITY_FIELDS,
  "location",
  "online_url",
]);
const EXCEPTION_IDENTITY_FIELDS = Object.freeze(["schedule_rule_id", "occurrence_date"]);
const EXCEPTION_CONTENT_FIELDS = Object.freeze([
  ...EXCEPTION_IDENTITY_FIELDS,
  "exception_type",
  "replacement_date",
  "replacement_start_time",
  "replacement_end_time",
  "replacement_location",
  "notes",
]);

const ICS_WEEKDAYS = Object.freeze({ SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 });

function text(value) {
  return String(value ?? "").trim();
}

function clone(value) {
  return structuredClone(value);
}

function normalizedLookupKey(value) {
  return text(value).normalize("NFKC").toLocaleLowerCase("zh-TW").replace(/\s+/g, " ");
}

function issue(code, message, { rowNumber = null, field = null, sourceText = "" } = {}) {
  return Object.freeze({ code, message, rowNumber, field, sourceText });
}

function friendlyScheduleValidation(error) {
  const message = text(error?.message);
  const replacements = [
    [/start_time is required/i, "缺少開始時間"],
    [/end_time is required/i, "缺少結束時間"],
    [/start_time must use HH:MM/i, "開始時間需使用 24 小時制 HH:MM"],
    [/end_time must use HH:MM/i, "結束時間需使用 24 小時制 HH:MM"],
    [/end_time must be later than start_time/i, "結束時間必須晚於開始時間"],
    [/weekday must be between 0 and 6/i, "星期欄位無法辨識，請使用星期一至星期日或 0 至 6"],
    [/week_pattern is unsupported/i, "週次規則無法辨識，請使用每週、單週、雙週或指定週"],
    [/specific week_pattern requires week_numbers/i, "指定週課程必須填寫明確週次"],
    [/valid_from must use YYYY-MM-DD/i, "開始日期需使用 YYYY-MM-DD"],
    [/valid_until must use YYYY-MM-DD/i, "結束日期需使用 YYYY-MM-DD"],
    [/valid_from is not a valid local date/i, "開始日期不是有效日期"],
    [/valid_until is not a valid local date/i, "結束日期不是有效日期"],
    [/valid_until must not be earlier than valid_from/i, "結束日期不可早於開始日期"],
    [/online_url must be a valid URL/i, "線上連結不是有效網址"],
    [/online_url must be a safe HTTP\(S\) URL/i, "線上連結只能使用安全的 HTTP 或 HTTPS 網址"],
  ];
  return replacements.find(([pattern]) => pattern.test(message))?.[1]
    ?? message
    ?? "欄位內容無法辨識";
}

function hash128(input) {
  let h1 = 1779033703;
  let h2 = 3144134277;
  let h3 = 1013904242;
  let h4 = 2773480762;
  for (let index = 0; index < input.length; index += 1) {
    const code = input.charCodeAt(index);
    h1 = h2 ^ Math.imul(h1 ^ code, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ code, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ code, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ code, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  return [h1, h2, h3, h4].map((value) => (value >>> 0).toString(16).padStart(8, "0")).join("");
}

export function stableCourseImportId(namespace, parts) {
  const digest = hash128(`${text(namespace)}\u001f${parts.map((part) => (
    Array.isArray(part) ? part.join(",") : text(part)
  )).join("\u001f")}`);
  const versioned = `${digest.slice(0, 12)}5${digest.slice(13, 16)}`;
  const variant = (parseInt(digest[16], 16) & 3) | 8;
  const uuidHex = `${versioned}${variant.toString(16)}${digest.slice(17)}`;
  return `${uuidHex.slice(0, 8)}-${uuidHex.slice(8, 12)}-${uuidHex.slice(12, 16)}-${uuidHex.slice(16, 20)}-${uuidHex.slice(20, 32)}`;
}

function keyFor(entity, fields) {
  return fields.map((field) => JSON.stringify(entity?.[field] ?? null)).join("|");
}

function persistable(entity) {
  const value = clone(entity);
  delete value.client_mutation_id;
  delete value._accountId;
  delete value._entityType;
  delete value._key;
  return value;
}

function indexByName(rows) {
  const result = new Map();
  rows.filter((row) => row && !row.deleted_at).forEach((row) => {
    const key = normalizedLookupKey(row.name);
    if (!key) return;
    if (!result.has(key)) result.set(key, []);
    result.get(key).push(row);
  });
  return result;
}

function resolveEntity({ id, name, rows, byName, entityLabel, rowNumber, sourceText }) {
  const explicitId = text(id);
  if (explicitId) {
    const match = rows.find((row) => !row.deleted_at && row.id === explicitId);
    if (!match) {
      return { error: issue(
        `unknown-${entityLabel}-id`,
        `${entityLabel === "course" ? "課程" : "學期"} ID「${explicitId}」不存在，Flowday 不會自行建立或猜測對應資料。`,
        { rowNumber, field: `${entityLabel}_id`, sourceText },
      ) };
    }
    return { entity: match };
  }
  const candidateName = text(name);
  if (!candidateName) return { entity: null };
  const matches = byName.get(normalizedLookupKey(candidateName)) ?? [];
  if (matches.length === 1) return { entity: matches[0] };
  if (matches.length > 1) {
    return { error: issue(
      `ambiguous-${entityLabel}-name`,
      `${entityLabel === "course" ? "課程" : "學期"}名稱「${candidateName}」有多筆相符資料，請改用明確 ID。`,
      { rowNumber, field: `${entityLabel}_name`, sourceText },
    ) };
  }
  return { error: issue(
    `unknown-${entityLabel}-name`,
    `找不到${entityLabel === "course" ? "課程" : "學期"}「${candidateName}」，請先建立資料或填入正確 ID。`,
    { rowNumber, field: `${entityLabel}_name`, sourceText },
  ) };
}

function normalizeHeader(value) {
  const candidate = normalizedLookupKey(value).replace(/[_-]+/g, " ");
  for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
    if (aliases.some((alias) => normalizedLookupKey(alias).replace(/[_-]+/g, " ") === candidate)) {
      return field;
    }
  }
  return null;
}

function parseWeekNumbers(value) {
  const candidate = text(value);
  if (!candidate) return [];
  return candidate.split(/[、,，;；\s]+/).filter(Boolean).map((item) => Number(item));
}

function explicitClock(value) {
  const candidate = text(value);
  const match = /^(\d{1,2}):([0-5]\d)(?::[0-5]\d)?$/.exec(candidate);
  if (!match || Number(match[1]) > 23) return candidate;
  return `${match[1].padStart(2, "0")}:${match[2]}`;
}

function buildContext(options) {
  const accountId = text(options.accountId);
  const belongsToAccount = (row) => !accountId || !text(row?.user_id) || text(row.user_id) === accountId;
  const courses = (options.courses ?? []).filter(belongsToAccount).map(clone);
  const semesters = (options.semesters ?? []).filter(belongsToAccount).map(clone);
  return Object.freeze({
    accountId,
    courses,
    semesters,
    courseByName: indexByName(courses),
    semesterByName: indexByName(semesters),
  });
}

function canonicalRuleInput(fields, source, context) {
  const courseResult = resolveEntity({
    id: fields.course_id,
    name: fields.course_name,
    rows: context.courses,
    byName: context.courseByName,
    entityLabel: "course",
    rowNumber: source.rowNumber,
    sourceText: source.sourceText,
  });
  if (courseResult.error) throw courseResult.error;
  if (!courseResult.entity) {
    throw issue("missing-course", "缺少課程，Flowday 不會從其他欄位猜測。", {
      rowNumber: source.rowNumber,
      field: "course",
      sourceText: source.sourceText,
    });
  }
  const semesterResult = resolveEntity({
    id: fields.semester_id,
    name: fields.semester_name,
    rows: context.semesters,
    byName: context.semesterByName,
    entityLabel: "semester",
    rowNumber: source.rowNumber,
    sourceText: source.sourceText,
  });
  if (semesterResult.error) throw semesterResult.error;
  const provisional = {
    user_id: context.accountId || undefined,
    course_id: courseResult.entity.id,
    semester_id: semesterResult.entity?.id ?? null,
    weekday: fields.weekday,
    start_time: explicitClock(fields.start_time),
    end_time: explicitClock(fields.end_time),
    week_pattern: text(fields.week_pattern) || "all",
    week_numbers: parseWeekNumbers(fields.week_numbers),
    valid_from: text(fields.valid_from) || null,
    valid_until: text(fields.valid_until) || null,
    location: text(fields.location) || null,
    online_url: text(fields.online_url) || null,
  };
  const id = stableCourseImportId("flowday-course-schedule-rule-v1", [
    context.accountId,
    ...RULE_IDENTITY_FIELDS.map((field) => provisional[field]),
  ]);
  return normalizeCourseScheduleRule({ ...provisional, id }, { accountId: context.accountId });
}

function fieldsFromRow(headerMap, values) {
  const result = {};
  headerMap.forEach((field, index) => {
    if (field) result[field] = values[index] ?? "";
  });
  return result;
}

function csvCandidates(source, format, context) {
  const parsed = parseDelimitedCourseRows(source, { delimiter: format === "tsv" ? "\t" : "," });
  if (!parsed.rows.length) {
    return { candidates: [], sourceRows: [], issues: [
      ...parsed.issues,
      issue("empty-import-file", "檔案沒有可匯入的課表列。"),
    ] };
  }
  const header = parsed.rows[0];
  const headerMap = header.values.map(normalizeHeader);
  const duplicateHeaders = headerMap.filter((field, index) => (
    field && headerMap.indexOf(field) !== index
  ));
  const missing = REQUIRED_HEADERS.filter((field) => !headerMap.includes(field));
  if (!headerMap.includes("course_id") && !headerMap.includes("course_name")) missing.push("course");
  const globalIssues = [...parsed.issues];
  if (duplicateHeaders.length) {
    globalIssues.push(issue(
      "duplicate-course-import-headers",
      `課表表頭重複對應到：${[...new Set(duplicateHeaders)].join("、")}。請保留一欄後再匯入。`,
      { rowNumber: header.rowNumber, sourceText: header.sourceText },
    ));
  }
  if (missing.length || duplicateHeaders.length) {
    if (missing.length) {
      globalIssues.push(issue(
        "missing-required-headers",
        `課表缺少必要欄位：${missing.join("、")}。Flowday 未匯入任何資料。`,
        { rowNumber: header.rowNumber, sourceText: header.sourceText },
      ));
    }
    return { candidates: [], sourceRows: parsed.rows.slice(1), issues: globalIssues };
  }
  const candidates = [];
  if (parsed.rows.length === 1) {
    globalIssues.push(issue(
      "empty-course-import-data",
      "課表只有表頭，沒有可匯入的資料列。",
      { rowNumber: header.rowNumber, sourceText: header.sourceText },
    ));
  }
  const sourceRows = parsed.rows.slice(1).map((row) => {
    const rowIssues = parsed.issues.filter((item) => item.rowNumber === row.rowNumber);
    if (row.values.length !== header.values.length) {
      rowIssues.push(issue(
        "column-count-mismatch",
        `第 ${row.rowNumber} 行有 ${row.values.length} 欄，表頭有 ${header.values.length} 欄，請確認分隔符號或引號。`,
        { rowNumber: row.rowNumber, sourceText: row.sourceText },
      ));
    }
    if (!rowIssues.length) {
      try {
        const entity = canonicalRuleInput(fieldsFromRow(headerMap, row.values), row, context);
        candidates.push({
          entityType: "course_schedule_rules",
          entity,
          source: row,
        });
      } catch (error) {
        rowIssues.push(error?.code ? error : issue(
          "invalid-course-schedule-row",
          `第 ${row.rowNumber} 行無法匯入：${friendlyScheduleValidation(error)}`,
          { rowNumber: row.rowNumber, sourceText: row.sourceText },
        ));
      }
    }
    return Object.freeze({ ...row, issues: Object.freeze(rowIssues) });
  });
  return { candidates, sourceRows, issues: globalIssues };
}

function parseIcsDateTime(property, label) {
  if (!property) throw new TypeError(`${label} is required`);
  const value = text(property.rawValue || property.value);
  const tzid = text(property.params?.TZID);
  const isDate = String(property.params?.VALUE ?? "").toUpperCase() === "DATE" || /^\d{8}$/.test(value);
  if (isDate) throw new TypeError(`${label} 是全天日期，不是可匯入的上課時間`);
  if (value.endsWith("Z")) {
    throw new TypeError(`${label} 使用 UTC；Flowday 不會在未確認時區時換算上課時間`);
  }
  if (tzid && !["ASIA/TAIPEI", "ASIA/TAIPEI/"].includes(tzid.toUpperCase())) {
    throw new TypeError(`${label} 使用未支援時區 ${tzid}；請先轉成 Asia/Taipei`);
  }
  const match = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(?:\d{2})?$/.exec(value);
  if (!match) throw new TypeError(`${label} 不是明確的本地日期時間`);
  const date = normalizeLocalDateKey(`${match[1]}-${match[2]}-${match[3]}`, {
    required: true,
    label,
  });
  const time = explicitClock(`${match[4]}:${match[5]}`);
  return Object.freeze({ date, time });
}

function parseRRule(property) {
  if (!property) return null;
  const rule = {};
  text(property.value).split(";").forEach((part) => {
    const equal = part.indexOf("=");
    if (equal > 0) rule[part.slice(0, equal).toUpperCase()] = part.slice(equal + 1);
  });
  return rule;
}

function datePlusDays(dateKey, days) {
  const [year, month, day] = dateKey.split("-").map(Number);
  const value = new Date(year, month - 1, day, 12, 0, 0, 0);
  value.setDate(value.getDate() + days);
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
}

function propertyValue(event, name) {
  return firstIcsProperty(event, name)?.value ?? "";
}

function weekdayFromDate(dateKey) {
  const [year, month, day] = dateKey.split("-").map(Number);
  return new Date(year, month - 1, day, 12, 0, 0, 0).getDay();
}

function parseUntil(rrule) {
  const raw = text(rrule?.UNTIL);
  if (!raw) return null;
  if (/T\d{6}Z$/.test(raw)) {
    throw new TypeError("RRULE UNTIL 使用 UTC；Flowday 不會在未確認時區時換算結束日期");
  }
  const match = /^(\d{4})(\d{2})(\d{2})(?:T\d{6}Z?)?$/.exec(raw);
  if (!match) throw new TypeError("RRULE UNTIL 不是明確日期");
  return normalizeLocalDateKey(`${match[1]}-${match[2]}-${match[3]}`, {
    required: true,
    label: "RRULE UNTIL",
  });
}

function parseIcsExDate(property) {
  const value = text(property?.rawValue || property?.value);
  const dateOnly = /^(\d{4})(\d{2})(\d{2})$/.exec(value);
  if (dateOnly) {
    return normalizeLocalDateKey(`${dateOnly[1]}-${dateOnly[2]}-${dateOnly[3]}`, {
      required: true,
      label: "EXDATE",
    });
  }
  return parseIcsDateTime(property, "EXDATE").date;
}

function icsEventCandidates(event, context, options) {
  const source = { rowNumber: event.rowNumber, sourceText: event.sourceText };
  const start = parseIcsDateTime(firstIcsProperty(event, "DTSTART"), "DTSTART");
  const end = parseIcsDateTime(firstIcsProperty(event, "DTEND"), "DTEND");
  if (end.date !== start.date) throw new TypeError("跨日 VEVENT 不是可安全匯入的固定課程時段");
  if (end.time <= start.time) throw new TypeError("DTEND 必須晚於 DTSTART");
  const fields = {
    course_id: propertyValue(event, "X-FLOWDAY-COURSE-ID") || options.courseId,
    course_name: propertyValue(event, "X-FLOWDAY-COURSE-NAME") || propertyValue(event, "SUMMARY"),
    semester_id: propertyValue(event, "X-FLOWDAY-SEMESTER-ID") || options.semesterId,
    semester_name: propertyValue(event, "X-FLOWDAY-SEMESTER-NAME") || options.semesterName,
    start_time: start.time,
    end_time: end.time,
    valid_from: start.date,
    location: propertyValue(event, "LOCATION"),
    online_url: propertyValue(event, "X-FLOWDAY-ONLINE-URL") || propertyValue(event, "URL"),
  };
  const courseResult = resolveEntity({
    id: fields.course_id,
    name: fields.course_name,
    rows: context.courses,
    byName: context.courseByName,
    entityLabel: "course",
    rowNumber: event.rowNumber,
    sourceText: event.sourceText,
  });
  if (courseResult.error) throw courseResult.error;
  if (!courseResult.entity) throw new TypeError("VEVENT 缺少可辨識的課程 ID 或名稱");
  const semesterResult = resolveEntity({
    id: fields.semester_id,
    name: fields.semester_name,
    rows: context.semesters,
    byName: context.semesterByName,
    entityLabel: "semester",
    rowNumber: event.rowNumber,
    sourceText: event.sourceText,
  });
  if (semesterResult.error) throw semesterResult.error;
  const semester = semesterResult.entity;
  const rrule = parseRRule(firstIcsProperty(event, "RRULE"));
  let weekdays = [weekdayFromDate(start.date)];
  let weekPattern = "all";
  let validUntil = start.date;
  if (rrule) {
    if (text(rrule.FREQ).toUpperCase() !== "WEEKLY") {
      throw new TypeError("Flowday 只會將明確的每週重複 VEVENT 匯入固定課表");
    }
    if (rrule.BYDAY) {
      const values = rrule.BYDAY.split(",");
      if (values.some((value) => !Object.hasOwn(ICS_WEEKDAYS, value))) {
        throw new TypeError("RRULE BYDAY 含有無法安全判讀的星期");
      }
      weekdays = [...new Set(values.map((value) => ICS_WEEKDAYS[value]))];
    }
    const interval = Number(rrule.INTERVAL || 1);
    if (![1, 2].includes(interval)) throw new TypeError("只支援每週或每兩週一次的固定課程");
    if (interval === 2) {
      if (!semester?.start_date) throw new TypeError("每兩週課程缺少學期起始日，無法判定單週或雙週");
      const firstWeek = courseWeekNumber(start.date, semester.start_date);
      if (!firstWeek) throw new TypeError("課程起始日早於學期，無法判定單週或雙週");
      weekPattern = firstWeek % 2 === 1 ? "odd" : "even";
    }
    validUntil = parseUntil(rrule);
    if (!validUntil && rrule.COUNT) {
      const count = Number(rrule.COUNT);
      if (!Number.isInteger(count) || count < 1 || weekdays.length !== 1) {
        throw new TypeError("RRULE COUNT 無法安全換算，請改用 UNTIL 或學期範圍");
      }
      validUntil = datePlusDays(start.date, (count - 1) * interval * 7);
    }
    validUntil ||= semester?.end_date ?? null;
    if (!validUntil) throw new TypeError("重複課程缺少 UNTIL、COUNT 或可確認的學期結束日");
  }
  const rules = weekdays.map((weekday) => canonicalRuleInput({
    ...fields,
    course_id: courseResult.entity.id,
    course_name: "",
    semester_id: semester?.id ?? null,
    semester_name: "",
    weekday,
    week_pattern: weekPattern,
    valid_until: validUntil,
  }, source, context));
  const exceptions = [];
  for (const property of event.properties?.EXDATE ?? []) {
    const values = property.rawValue.split(",");
    values.forEach((value) => {
      const exclusionDate = parseIcsExDate({ ...property, rawValue: value, value });
      const matchingRule = rules.find((rule) => rule.weekday === weekdayFromDate(exclusionDate));
      if (!matchingRule) throw new TypeError(`EXDATE ${exclusionDate} 找不到相符的上課星期`);
      const exceptionId = stableCourseImportId("flowday-course-occurrence-exception-v1", [
        context.accountId,
        matchingRule.id,
        exclusionDate,
      ]);
      exceptions.push(normalizeCourseOccurrenceException({
        id: exceptionId,
        user_id: context.accountId || undefined,
        schedule_rule_id: matchingRule.id,
        occurrence_date: exclusionDate,
        exception_type: "cancelled",
        notes: "由 iCalendar EXDATE 匯入",
      }, { accountId: context.accountId }));
    });
  }
  return [...rules.map((entity) => ({ entityType: "course_schedule_rules", entity, source })),
    ...exceptions.map((entity) => ({ entityType: "course_occurrence_exceptions", entity, source }))];
}

function icsCandidates(source, context, options) {
  const parsed = parseIcsCourseEvents(source);
  const candidates = [];
  const sourceRows = parsed.events.map((event) => {
    const rowIssues = parsed.issues.filter((item) => (
      item.rowNumber >= event.rowNumber && item.rowNumber <= event.endLine
    ));
    if (!rowIssues.length) {
      try {
        candidates.push(...icsEventCandidates(event, context, options));
      } catch (error) {
        rowIssues.push(error?.code ? error : issue(
          "invalid-ics-course-event",
          `第 ${event.rowNumber} 行的行程無法匯入：${error.message}`,
          { rowNumber: event.rowNumber, sourceText: event.sourceText },
        ));
      }
    }
    return Object.freeze({
      rowNumber: event.rowNumber,
      sourceText: event.sourceText,
      issues: Object.freeze(rowIssues),
    });
  });
  return { candidates, sourceRows, issues: [...parsed.issues] };
}

function finalizePreview(parsed, options, capability) {
  const expectedAccountId = text(options.accountId);
  const belongsToAccount = (row) => (
    !expectedAccountId || !text(row?.user_id) || text(row.user_id) === expectedAccountId
  );
  const existingByType = {
    course_schedule_rules: (options.existingRules ?? [])
      .filter((row) => row && !row.deleted_at && belongsToAccount(row)),
    course_occurrence_exceptions: (options.existingExceptions ?? [])
      .filter((row) => row && !row.deleted_at && belongsToAccount(row)),
  };
  const seen = {
    course_schedule_rules: new Map(),
    course_occurrence_exceptions: new Map(),
  };
  const rowsByNumber = new Map(parsed.sourceRows.map((row) => [row.rowNumber, {
    ...row,
    entities: [],
    status: row.issues?.length ? "error" : "pending",
  }]));
  const operations = [];
  const records = [];
  const duplicateRecords = [];
  const updateRecords = [];
  const idRemap = new Map();
  const statusPriority = Object.freeze({ pending: 0, duplicate: 1, ready: 2, update: 3, error: 4 });
  const setRowStatus = (row, status) => {
    if (!row || statusPriority[status] <= statusPriority[row.status]) return;
    row.status = status;
  };

  parsed.candidates.forEach((rawCandidate) => {
    const candidate = rawCandidate.entityType === "course_occurrence_exceptions"
      && idRemap.has(rawCandidate.entity.schedule_rule_id)
      ? {
        ...rawCandidate,
        entity: normalizeCourseOccurrenceException({
          ...rawCandidate.entity,
          schedule_rule_id: idRemap.get(rawCandidate.entity.schedule_rule_id),
        }, { accountId: options.accountId }),
      }
      : rawCandidate;
    const identityFields = candidate.entityType === "course_schedule_rules"
      ? RULE_IDENTITY_FIELDS
      : EXCEPTION_IDENTITY_FIELDS;
    const contentFields = candidate.entityType === "course_schedule_rules"
      ? RULE_CONTENT_FIELDS
      : EXCEPTION_CONTENT_FIELDS;
    const identity = keyFor(candidate.entity, identityFields);
    const sourceRow = rowsByNumber.get(candidate.source.rowNumber);
    if (seen[candidate.entityType].has(identity)) {
      const duplicate = Object.freeze({
        entityType: candidate.entityType,
        entity: candidate.entity,
        duplicateOf: seen[candidate.entityType].get(identity).id,
        source: candidate.source,
      });
      duplicateRecords.push(duplicate);
      if (sourceRow) {
        sourceRow.entities.push(duplicate);
        setRowStatus(sourceRow, "duplicate");
      }
      return;
    }
    seen[candidate.entityType].set(identity, candidate.entity);
    const existing = existingByType[candidate.entityType]
      .find((row) => keyFor(row, identityFields) === identity);
    if (existing && keyFor(existing, contentFields) === keyFor(candidate.entity, contentFields)) {
      const duplicate = Object.freeze({
        entityType: candidate.entityType,
        entity: clone(existing),
        duplicateOf: existing.id,
        source: candidate.source,
      });
      duplicateRecords.push(duplicate);
      if (sourceRow) {
        sourceRow.entities.push(duplicate);
        setRowStatus(sourceRow, "duplicate");
      }
      if (candidate.entityType === "course_schedule_rules") {
        idRemap.set(candidate.entity.id, existing.id);
      }
      return;
    }
    const entity = existing
      ? (candidate.entityType === "course_schedule_rules"
        ? normalizeCourseScheduleRule({ ...candidate.entity, id: existing.id }, {
          accountId: options.accountId,
          existing,
        })
        : normalizeCourseOccurrenceException({ ...candidate.entity, id: existing.id }, {
          accountId: options.accountId,
          existing,
        }))
      : candidate.entity;
    if (candidate.entityType === "course_schedule_rules") {
      idRemap.set(candidate.entity.id, entity.id);
    }
    const record = Object.freeze({
      entityType: candidate.entityType,
      entity,
      source: candidate.source,
      action: existing ? "update" : "create",
    });
    records.push(record);
    if (existing) updateRecords.push(record);
    operations.push(Object.freeze({
      action: "upsert",
      entityType: candidate.entityType,
      id: entity.id,
      value: Object.freeze(persistable(entity)),
    }));
    if (sourceRow) {
      sourceRow.entities.push(record);
      setRowStatus(sourceRow, existing ? "update" : "ready");
    }
  });

  const rows = [...rowsByNumber.values()].map((row) => Object.freeze({
    ...row,
    entities: Object.freeze(row.entities),
    status: row.status === "pending" ? "error" : row.status,
  }));
  const rowErrorRanges = rows.filter((row) => row.status === "error")
    .map((row) => [row.rowNumber, row.endLine ?? row.rowNumber]);
  const globalErrorCount = parsed.issues.filter((item) => !rowErrorRanges.some(([start, end]) => (
    item.rowNumber >= start && item.rowNumber <= end
  ))).length;
  const errorCount = rowErrorRanges.length + globalErrorCount;
  const status = operations.length
    ? (errorCount ? "partial" : "ready")
    : (duplicateRecords.length && !errorCount ? "duplicate" : "invalid");
  return Object.freeze({
    status,
    format: capability.format,
    supported: true,
    requiresConfirmation: operations.length > 0,
    rows: Object.freeze(rows),
    issues: Object.freeze(parsed.issues),
    records: Object.freeze(records),
    duplicates: Object.freeze(duplicateRecords),
    updates: Object.freeze(updateRecords),
    counts: Object.freeze({
      sourceRows: rows.length,
      ready: records.length - updateRecords.length,
      updates: updateRecords.length,
      duplicates: duplicateRecords.length,
      errors: errorCount,
    }),
    transactionPlan: operations.length ? Object.freeze({
      status: "ready",
      targetThingId: null,
      operations: Object.freeze(operations),
    }) : null,
  });
}

export function previewCourseScheduleImport({
  fileName = "",
  mimeType = "",
  source = "",
  ...options
} = {}) {
  const capability = detectCourseImportCapability({ fileName, mimeType });
  if (!capability.supported) {
    return Object.freeze({
      status: "unsupported",
      ...capability,
      rows: Object.freeze([]),
      issues: Object.freeze([issue(capability.code, capability.reason)]),
      records: Object.freeze([]),
      duplicates: Object.freeze([]),
      updates: Object.freeze([]),
      counts: Object.freeze({ sourceRows: 0, ready: 0, updates: 0, duplicates: 0, errors: 1 }),
      requiresConfirmation: false,
      transactionPlan: null,
    });
  }
  if (!text(options.accountId)) {
    return Object.freeze({
      status: "invalid",
      format: capability.format,
      supported: true,
      rows: Object.freeze([]),
      issues: Object.freeze([issue(
        "missing-active-account",
        "找不到目前 Flowday 帳號，為避免資料寫入錯誤帳號，課表尚未解析或匯入。",
      )]),
      records: Object.freeze([]),
      duplicates: Object.freeze([]),
      updates: Object.freeze([]),
      counts: Object.freeze({ sourceRows: 0, ready: 0, updates: 0, duplicates: 0, errors: 1 }),
      requiresConfirmation: false,
      transactionPlan: null,
    });
  }
  const context = buildContext(options);
  const parsed = capability.format === "ics"
    ? icsCandidates(source, context, options)
    : csvCandidates(source, capability.format, context);
  return finalizePreview(parsed, options, capability);
}

export function buildPreviousSemesterScheduleDraft({
  accountId = "",
  sourceSemesterId,
  targetSemester,
  sourceRules = [],
  existingRules = [],
  courseIdMap = {},
} = {}) {
  const sourceId = text(sourceSemesterId);
  const targetId = text(targetSemester?.id);
  const targetStart = text(targetSemester?.start_date ?? targetSemester?.startDate);
  const targetEnd = text(targetSemester?.end_date ?? targetSemester?.endDate);
  const issues = [];
  if (!text(accountId)) issues.push(issue("missing-active-account", "缺少目前 Flowday 帳號，無法建立跨學期課表草稿。"));
  if (!sourceId) issues.push(issue("missing-source-semester", "缺少來源學期，無法建立複製草稿。"));
  if (!targetId) issues.push(issue("missing-target-semester", "缺少目標學期，無法建立複製草稿。"));
  if (sourceId && targetId && sourceId === targetId) {
    issues.push(issue("same-semester-copy", "來源學期與目標學期相同，Flowday 不會建立重複草稿。"));
  }
  if (text(targetSemester?.user_id) && text(targetSemester.user_id) !== text(accountId)) {
    issues.push(issue("target-semester-account-mismatch", "目標學期不屬於目前帳號，無法建立課表草稿。"));
  }
  try {
    normalizeLocalDateKey(targetStart, { required: true, label: "target semester start_date" });
    normalizeLocalDateKey(targetEnd, { required: true, label: "target semester end_date" });
    if (targetEnd < targetStart) throw new RangeError("目標學期結束日早於開始日");
  } catch (error) {
    issues.push(issue("invalid-target-semester-dates", `目標學期日期不完整：${error.message}`));
  }
  const mapping = courseIdMap instanceof Map
    ? courseIdMap
    : new Map(Object.entries(courseIdMap ?? {}));
  const candidates = [];
  if (!issues.length) {
    sourceRules.filter((row) => !row.deleted_at && row.semester_id === sourceId).forEach((row) => {
      try {
        const source = normalizeCourseScheduleRule(row, { accountId });
        const targetCourseId = text(mapping.get(source.course_id)) || source.course_id;
        const provisional = {
          ...source,
          id: stableCourseImportId("flowday-course-schedule-rule-v1", [
            accountId,
            targetCourseId,
            targetId,
            source.weekday,
            source.start_time,
            source.end_time,
            source.week_pattern,
            source.week_numbers,
            targetStart,
            targetEnd,
          ]),
          course_id: targetCourseId,
          semester_id: targetId,
          valid_from: targetStart,
          valid_until: targetEnd,
          revision: 0,
          created_at: undefined,
          updated_at: undefined,
        };
        candidates.push(normalizeCourseScheduleRule(provisional, { accountId }));
      } catch (error) {
        issues.push(issue(
          "invalid-source-schedule-rule",
          `上課規則 ${text(row?.id) || "（無 ID）"} 無法複製：${friendlyScheduleValidation(error)}`,
          { sourceText: JSON.stringify(row) },
        ));
      }
    });
  }
  const existingKeys = new Set(existingRules.filter((row) => (
    !row.deleted_at && (!text(row.user_id) || text(row.user_id) === text(accountId))
  ))
    .map((row) => keyFor(row, RULE_IDENTITY_FIELDS)));
  const seen = new Set();
  const records = [];
  const duplicates = [];
  candidates.forEach((entity) => {
    const identity = keyFor(entity, RULE_IDENTITY_FIELDS);
    if (seen.has(identity) || existingKeys.has(identity)) duplicates.push(entity);
    else {
      seen.add(identity);
      records.push(entity);
    }
  });
  const draftOperations = records.map((entity) => Object.freeze({
    action: "upsert",
    entityType: "course_schedule_rules",
    id: entity.id,
    value: Object.freeze(persistable(entity)),
  }));
  const status = issues.length && !records.length
    ? "invalid"
    : records.length
      ? "draft"
      : duplicates.length
        ? "duplicate"
        : "empty";
  return Object.freeze({
    status,
    requiresConfirmation: status === "draft",
    sourceSemesterId: sourceId,
    targetSemesterId: targetId,
    records: Object.freeze(records),
    duplicates: Object.freeze(duplicates),
    issues: Object.freeze(issues),
    counts: Object.freeze({
      source: sourceRules.filter((row) => !row.deleted_at && row.semester_id === sourceId).length,
      draft: records.length,
      duplicates: duplicates.length,
      errors: issues.length,
    }),
    draftOperations: Object.freeze(draftOperations),
    transactionPlan: null,
    note: "這是待確認草稿；不會自動寫入 Repository，也不會沿用上學期的臨時停課或補課。",
  });
}

export function confirmCourseScheduleDraft(draft) {
  if (draft?.status !== "draft" || !draft.requiresConfirmation || !draft.draftOperations?.length) {
    throw new TypeError("只有有效且經使用者確認的課表草稿可以轉成 transaction plan");
  }
  return Object.freeze({
    status: "ready",
    targetThingId: null,
    operations: Object.freeze(draft.draftOperations.map((operation) => Object.freeze(clone(operation)))),
  });
}
