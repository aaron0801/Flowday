import { getDayDistance, localDateKey, parseLocalDate } from "../utils/date.js";

function examDate(exam) {
  return String(exam?.start_date ?? exam?.due_date ?? "").slice(0, 10);
}

function topicSort(left, right) {
  return Number(left.sort_order ?? 0) - Number(right.sort_order ?? 0)
    || String(left.created_at ?? "").localeCompare(String(right.created_at ?? ""))
    || String(left.id).localeCompare(String(right.id));
}

function courseMap(courses) {
  return new Map(
    (Array.isArray(courses) ? courses : [])
      .filter((course) => course?.id && !course.deleted_at)
      .map((course) => [course.id, course]),
  );
}

function dateKeys(start, count) {
  const value = parseLocalDate(start);
  if (Number.isNaN(value.getTime())) return [];
  value.setHours(12, 0, 0, 0);
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(value.getTime());
    date.setDate(date.getDate() + index);
    return localDateKey(date);
  });
}

export function selectExamRecord({
  things = [],
  examDetails = [],
  itemBlocks = [],
  courses = [],
} = {}, examId) {
  const exam = things.find((thing) =>
    thing?.id === examId
    && thing.type === "exam"
    && !thing.deleted_at);
  if (!exam) return null;
  const detail = examDetails.find((row) =>
    row?.thing_id === examId
    && !row.deleted_at) ?? null;
  const blocks = itemBlocks
    .filter((block) => block?.thing_id === examId && !block.deleted_at)
    .sort(topicSort);
  const reviewTopics = blocks.filter((block) => block.block_type === "review-topic");
  const packingItems = blocks.filter((block) => block.block_type === "packing-item");
  return Object.freeze({
    exam,
    detail,
    course: courseMap(courses).get(exam.course_id) ?? null,
    blocks: Object.freeze(blocks),
    reviewTopics: Object.freeze(reviewTopics),
    packingItems: Object.freeze(packingItems),
  });
}

export function selectUpcomingExams(things, {
  reference = new Date(),
  days = 90,
  includePast = false,
} = {}) {
  const today = localDateKey(reference);
  return Object.freeze(
    (Array.isArray(things) ? things : [])
      .filter((thing) => {
        if (thing?.type !== "exam" || thing.deleted_at) return false;
        if (["completed", "cancelled", "archived"].includes(thing.status)) return false;
        const date = examDate(thing);
        if (!date) return true;
        const distance = getDayDistance(date, reference);
        return Number.isFinite(distance)
          && (includePast || date >= today)
          && distance <= Math.max(0, Number(days) || 0);
      })
      .sort((left, right) =>
        (examDate(left) || "9999-12-31").localeCompare(examDate(right) || "9999-12-31")
        || String(left.start_time ?? left.due_time ?? "").localeCompare(
          String(right.start_time ?? right.due_time ?? ""),
        )
        || String(left.title).localeCompare(String(right.title), "zh-Hant")
        || String(left.id).localeCompare(String(right.id))),
  );
}

/**
 * 建立唯讀複習安排。topic 仍指向原 item_block，不建立正式資料副本。
 */
export function buildExamReviewPlan(record, {
  reference = new Date(),
  maximumDays = 14,
} = {}) {
  if (!record?.exam || record.exam.type !== "exam") {
    throw new TypeError("A valid exam record is required");
  }
  const date = examDate(record.exam);
  const distance = date ? getDayDistance(date, reference) : Number.NaN;
  const remaining = record.reviewTopics.filter((topic) => !topic.completed);
  const completedCount = record.reviewTopics.length - remaining.length;
  const progress = record.reviewTopics.length
    ? Math.round((completedCount / record.reviewTopics.length) * 100)
    : Number.isFinite(Number(record.detail?.review_progress))
      ? Number(record.detail.review_progress)
      : null;
  const dayCount = Number.isFinite(distance) && distance >= 0
    ? Math.max(1, Math.min(distance + 1, maximumDays))
    : 0;
  const days = dateKeys(localDateKey(reference), dayCount).map((dateKey) => ({
    date: dateKey,
    topics: [],
  }));
  remaining.forEach((topic, index) => {
    if (!days.length) return;
    days[index % days.length].topics.push(Object.freeze({
      id: `${topic.id}:${days[index % days.length].date}`,
      topic,
    }));
  });

  return Object.freeze({
    exam: record.exam,
    examDate: date,
    daysUntilExam: Number.isFinite(distance) ? distance : null,
    isPast: Number.isFinite(distance) && distance < 0,
    isToday: distance === 0,
    progress,
    completedCount,
    totalTopics: record.reviewTopics.length,
    remainingCount: remaining.length,
    needsDate: !date,
    days: Object.freeze(days.map((day) => Object.freeze({
      date: day.date,
      topics: Object.freeze(day.topics),
    }))),
  });
}
