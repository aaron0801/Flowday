import {
  parseCommandQuery,
  thingDateForCommandCenter,
} from "./query.js";
import { localDateKey } from "../utils/date.js";

const TERMINAL_STATUSES = new Set(["completed", "cancelled", "archived"]);
const TYPE_LABELS = Object.freeze({
  assignment: "作業",
  exam: "考試",
  "course-session": "課程",
  "school-event": "校務",
  reminder: "提醒",
  "personal-event": "個人行程",
  "project-stage": "專案",
  draft: "草稿",
  "inbox-item": "收件匣",
  course: "課程",
});

export function canonicalSearchText(value) {
  return String(value ?? "")
    .normalize("NFKC")
    .toLocaleLowerCase("zh-Hant")
    .replace(/\s+/g, " ")
    .trim();
}

function searchableValues(value, depth = 0) {
  if (value == null || depth > 4) return [];
  if (["string", "number", "boolean"].includes(typeof value)) return [String(value)];
  if (Array.isArray(value)) return value.flatMap((item) => searchableValues(item, depth + 1));
  if (typeof value === "object") {
    return Object.values(value).flatMap((item) => searchableValues(item, depth + 1));
  }
  return [];
}

function activeRows(rows) {
  return (Array.isArray(rows) ? rows : []).filter((row) => row?.id && !row.deleted_at);
}

function rowsByThing(rows) {
  const result = new Map();
  activeRows(rows).forEach((row) => {
    if (!row.thing_id) return;
    const values = result.get(row.thing_id) ?? [];
    values.push(row);
    result.set(row.thing_id, values);
  });
  return result;
}

function singleRowByThing(rows) {
  return new Map(
    activeRows(rows)
      .filter((row) => row.thing_id)
      .map((row) => [row.thing_id, row]),
  );
}

function tagNamesByThing(snapshot) {
  const tagById = new Map(activeRows(snapshot.tags).map((tag) => [tag.id, tag.name]));
  const result = new Map();
  activeRows(snapshot.thing_tags).forEach((relation) => {
    const name = tagById.get(relation.tag_id);
    if (!relation.thing_id || !name) return;
    const values = result.get(relation.thing_id) ?? [];
    values.push(name);
    result.set(relation.thing_id, values);
  });
  return result;
}

function physicalDelivery(values) {
  return /(?:實體|紙本|模型|展板|海報|列印|印刷|作品|成品|現場繳交|親自繳交)/i.test(
    canonicalSearchText(values.join(" ")),
  );
}

function dateSearchVariants(value) {
  const match = String(value ?? "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return [];
  const [, year, month, day] = match;
  const numericMonth = Number(month);
  const numericDay = Number(day);
  return [
    `${year}/${numericMonth}/${numericDay}`,
    `${numericMonth}/${numericDay}`,
    `${numericMonth}月${numericDay}日`,
    `${year}年${numericMonth}月${numericDay}日`,
  ];
}

function typeRoute(type, id) {
  if (type === "assignment") return `/assignments/${encodeURIComponent(id)}`;
  if (type === "exam") return `/exams/${encodeURIComponent(id)}`;
  if (["draft", "inbox-item"].includes(type)) return "/inbox";
  if (type === "school-event") return "/school-calendar";
  return "/calendar";
}

function makeThingDocument(thing, context) {
  const course = context.courseById.get(thing.course_id) ?? null;
  const blocks = context.blocksByThing.get(thing.id) ?? [];
  const detail = context.assignmentDetails.get(thing.id) ?? null;
  const examDetail = context.examDetails.get(thing.id) ?? null;
  const links = context.linksByThing.get(thing.id) ?? [];
  const attachments = context.attachmentsByThing.get(thing.id) ?? [];
  const tags = context.tagsByThing.get(thing.id) ?? [];
  const blockText = blocks.flatMap((row) => [row.content, row.source_text]);
  const detailText = detail ? [
    detail.assignment_type,
    detail.suggested_start_date,
    detail.actual_start_date,
    detail.submission_platform,
    detail.submission_url,
    detail.delivery_specification,
    detail.filename_rule,
    detail.penalty_rule,
    detail.internal_due_date,
    detail.internal_due_time,
  ] : [];
  const examText = examDetail ? [
    examDetail.scope,
    ...searchableValues(examDetail.question_types),
    examDetail.room,
    examDetail.seat,
    ...searchableValues(examDetail.allowed_items),
    examDetail.makeup_information,
  ] : [];
  const linkText = links.flatMap((row) => [row.label, row.url]);
  const attachmentText = attachments.flatMap((row) => [
    row.name,
    row.media_type,
    row.external_url,
  ]);
  const allValues = [
    thing.title,
    thing.notes,
    thing.location,
    thing.source_text,
    thing.start_date,
    thing.end_date,
    thing.due_date,
    thing.start_time,
    thing.due_time,
    ...dateSearchVariants(thing.start_date),
    ...dateSearchVariants(thing.end_date),
    ...dateSearchVariants(thing.due_date),
    TYPE_LABELS[thing.type],
    course?.name,
    course?.teacher,
    course?.room,
    ...blockText,
    ...detailText,
    ...examText,
    ...linkText,
    ...attachmentText,
    ...tags,
  ].filter(Boolean);
  const incompleteDeliverable = blocks.some((row) =>
    row.block_type === "deliverable" && row.completed !== true);
  const scheduledDates = blocks
    .map((row) => row.scheduled_date)
    .filter(Boolean);
  return Object.freeze({
    searchResult: true,
    id: thing.id,
    entityId: thing.id,
    type: thing.type,
    typeLabel: TYPE_LABELS[thing.type] ?? "事項",
    title: String(thing.title ?? "未命名事項"),
    status: String(thing.status ?? ""),
    priority: String(thing.priority ?? "normal"),
    date: thingDateForCommandCenter(thing),
    endDate: thing.type === "assignment" || thing.type === "project-stage"
      ? thing.due_date ?? ""
      : thing.end_date ?? thing.start_date ?? thing.due_date ?? "",
    time: thing.type === "assignment" || thing.type === "project-stage"
      ? String(thing.due_time ?? "").slice(0, 5)
      : String(thing.start_time ?? thing.due_time ?? "").slice(0, 5),
    courseId: thing.course_id ?? "",
    courseName: course?.name ?? "",
    route: typeRoute(thing.type, thing.id),
    searchableText: canonicalSearchText(allValues.join(" ")),
    tags: Object.freeze([...tags]),
    flags: Object.freeze({
      missingStartDate: !thing.start_date,
      incompleteDeliverable,
      physicalDelivery: physicalDelivery([
        ...blockText,
        detail?.delivery_specification,
        detail?.submission_platform,
      ].filter(Boolean)),
    }),
    scheduledDates: Object.freeze(scheduledDates),
    createdAt: String(thing.created_at ?? ""),
    updatedAt: String(thing.updated_at ?? ""),
    entity: thing,
  });
}

function makeCourseDocument(course) {
  const values = [
    course.name,
    course.teacher,
    course.room,
    course.notes,
    course.platform_url,
    course.platform_name,
    ...searchableValues(course.common_links),
    ...searchableValues(course.schedule),
  ].filter(Boolean);
  return Object.freeze({
    searchResult: true,
    id: `course:${course.id}`,
    entityId: course.id,
    type: "course",
    typeLabel: "課程",
    title: String(course.name ?? "未命名課程"),
    status: course.archived_at ? "archived" : "",
    priority: "normal",
    date: "",
    endDate: "",
    time: "",
    courseId: course.id,
    courseName: String(course.name ?? ""),
    route: `/courses/${encodeURIComponent(course.id)}`,
    searchableText: canonicalSearchText(values.join(" ")),
    tags: Object.freeze([]),
    flags: Object.freeze({
      missingStartDate: false,
      incompleteDeliverable: false,
      physicalDelivery: false,
    }),
    scheduledDates: Object.freeze([]),
    createdAt: String(course.created_at ?? ""),
    updatedAt: String(course.updated_at ?? ""),
    entity: course,
  });
}

function makeSchoolEventDocument(event) {
  const values = [
    event.title,
    event.description,
    event.category,
    event.semester,
    event.startDate,
    event.endDate,
    ...(event.audience ?? []),
    event.sourceText,
    ...dateSearchVariants(event.startDate),
    ...dateSearchVariants(event.endDate),
  ].filter(Boolean);
  return Object.freeze({
    searchResult: true,
    id: `school-event:${event.id}`,
    entityId: event.id,
    type: "school-event",
    typeLabel: "校務",
    title: String(event.title ?? "未命名校務事件"),
    status: event.userStatus === "handled" ? "completed" : "planned",
    priority: event.importance ?? "normal",
    date: event.startDate ?? "",
    endDate: event.endDate ?? event.startDate ?? "",
    time: "",
    courseId: "",
    courseName: "",
    route: "/school-calendar",
    searchableText: canonicalSearchText(values.join(" ")),
    tags: Object.freeze([]),
    flags: Object.freeze({
      missingStartDate: !event.startDate,
      incompleteDeliverable: false,
      physicalDelivery: false,
    }),
    scheduledDates: Object.freeze([]),
    createdAt: String(event.createdAt ?? ""),
    updatedAt: String(event.updatedAt ?? ""),
    entity: event,
  });
}

function makeAgendaCourseDocument(item) {
  const values = [
    item.title,
    item.subtitle,
    item.courseName,
    item.categoryLabel,
    item.startDate,
    item.startTime,
    item.endTime,
    ...dateSearchVariants(item.startDate),
  ].filter(Boolean);
  return Object.freeze({
    searchResult: true,
    id: `agenda:${item.id}`,
    entityId: item.sourceId,
    type: "course-session",
    typeLabel: "課程",
    title: String(item.title ?? "未命名課程"),
    status: item.completed ? "completed" : "planned",
    priority: String(item.priority ?? "normal"),
    date: item.startDate ?? "",
    endDate: item.endDate ?? item.startDate ?? "",
    time: item.startTime ?? "",
    courseId: item.courseId ?? "",
    courseName: item.courseName ?? "",
    route: item.route || "/timetable",
    searchableText: canonicalSearchText(values.join(" ")),
    tags: Object.freeze([]),
    flags: Object.freeze({
      missingStartDate: !item.startDate,
      incompleteDeliverable: false,
      physicalDelivery: false,
    }),
    scheduledDates: Object.freeze([]),
    createdAt: "",
    updatedAt: "",
    entity: item,
  });
}

export function buildGlobalSearchIndex(snapshot = {}, {
  schoolEvents = [],
  agendaItems = [],
} = {}) {
  const courses = activeRows(snapshot.courses);
  const context = {
    courseById: new Map(courses.map((course) => [course.id, course])),
    blocksByThing: rowsByThing(snapshot.item_blocks),
    assignmentDetails: singleRowByThing(snapshot.assignment_details),
    examDetails: singleRowByThing(snapshot.exam_details),
    linksByThing: rowsByThing(snapshot.item_links),
    attachmentsByThing: rowsByThing(snapshot.item_attachments),
    tagsByThing: tagNamesByThing(snapshot),
  };
  return Object.freeze([
    ...activeRows(snapshot.things).map((thing) => makeThingDocument(thing, context)),
    ...courses.map(makeCourseDocument),
    ...(Array.isArray(schoolEvents) ? schoolEvents : [])
      .filter((event) => event?.id && !event.isHidden)
      .map(makeSchoolEventDocument),
    ...(Array.isArray(agendaItems) ? agendaItems : [])
      .filter((item) => (
        item?.id
        && item.sourceType === "timetable"
        && item.metadata?.thingType === "course-session"
      ))
      .map(makeAgendaCourseDocument),
  ]);
}

function matchesText(searchableText, queryText) {
  if (!queryText) return true;
  const text = canonicalSearchText(queryText);
  if (searchableText.includes(text)) return true;
  const terms = text.split(" ").filter(Boolean);
  if (terms.length > 1 && terms.every((term) => searchableText.includes(term))) return true;
  const action = text.match(/^(上傳|繳交|提交|列印|攜帶)(.{2,})$/);
  return Boolean(action && searchableText.includes(action[1]) && searchableText.includes(action[2]));
}

function matchesDate(document, range) {
  if (!range) return true;
  if (range.kind === "undated") return !document.date;
  if (range.kind === "overdue") {
    return Boolean(
      (document.endDate || document.date)
      && (document.endDate || document.date) < range.start
      && !TERMINAL_STATUSES.has(document.status),
    );
  }
  return Boolean(
    document.date
    && document.date <= range.end
    && (document.endDate || document.date) >= range.start,
  );
}

function documentPriority(priority) {
  return { critical: 0, high: 1, normal: 2, low: 3 }[priority] ?? 2;
}

function compareSearchDocuments(left, right, today) {
  const leftOverdue = left.date && left.date < today && !TERMINAL_STATUSES.has(left.status);
  const rightOverdue = right.date && right.date < today && !TERMINAL_STATUSES.has(right.status);
  return Number(rightOverdue) - Number(leftOverdue)
    || (left.date || "9999-12-31").localeCompare(right.date || "9999-12-31")
    || documentPriority(left.priority) - documentPriority(right.priority)
    || left.title.localeCompare(right.title, "zh-Hant")
    || left.id.localeCompare(right.id);
}

export function selectGlobalSearchResults(snapshot, queryInput, {
  schoolEvents = [],
  agendaItems = [],
  reference = new Date(),
  includeTerminal = true,
  limit = 100,
} = {}) {
  const query = typeof queryInput === "object" && queryInput?.query != null
    ? queryInput
    : parseCommandQuery(queryInput, { reference });
  const today = localDateKey(reference);
  const documents = buildGlobalSearchIndex(snapshot, { schoolEvents, agendaItems });
  const matches = documents
    .filter((document) => includeTerminal || !TERMINAL_STATUSES.has(document.status))
    .filter((document) => {
      if (!query.type) return true;
      if (query.type === "course-session") {
        return document.type === "course-session" || document.type === "course";
      }
      return document.type === query.type;
    })
    .filter((document) => matchesDate(document, query.dateRange))
    .filter((document) => matchesText(document.searchableText, query.text))
    .sort((left, right) => compareSearchDocuments(left, right, today));
  return Object.freeze({
    query,
    items: Object.freeze(matches.slice(0, Math.max(0, Number(limit) || 0))),
    total: matches.length,
    emptyReason: matches.length
      ? ""
      : query.query
        ? "沒有符合這個查詢的內容"
        : "目前沒有可搜尋的內容",
  });
}
