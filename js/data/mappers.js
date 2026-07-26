import { combineDateTime } from "../utils/date.js";

const PRIORITY_TO_CLOUD = Object.freeze({ 高: "high", 中: "normal", 低: "low" });
const PRIORITY_FROM_CLOUD = Object.freeze({ high: "高", normal: "中", low: "低" });
const STATUS_TO_CLOUD = Object.freeze({
  未開始: "not-started",
  進行中: "in-progress",
  已完成: "completed",
});
const STATUS_FROM_CLOUD = Object.freeze({
  "not-started": "未開始",
  "in-progress": "進行中",
  completed: "已完成",
});

export function repositoryToStateInput(snapshot = {}) {
  const blocks = snapshot.assignment_blocks ?? [];
  const assignments = (snapshot.assignments ?? []).map((assignment) => ({
    id: assignment.id,
    courseId: assignment.course_id ?? "",
    title: assignment.title,
    dueAt: assignment.due_date
      ? combineDateTime(
        assignment.due_date,
        assignment.has_time && assignment.due_time
          ? String(assignment.due_time).slice(0, 5)
          : "",
      )
      : "",
    priority: PRIORITY_FROM_CLOUD[assignment.priority] ?? "中",
    completedAt: assignment.completed_at ?? null,
    manualInProgress: assignment.status === "in-progress",
    createdAt: assignment.created_at,
    updatedAt: assignment.updated_at,
    nextStepId: assignment.next_action ?? "",
    description: "",
    notes: "",
    originalAnnouncement: assignment.original_announcement ?? "",
    parserVersion: assignment.parser_version ?? "",
    parserWarnings: assignment.parser_metadata?.warnings ?? [],
    sourceSegments: assignment.parser_metadata?.sourceSegments ?? [],
  }));
  const blockRows = (type) => blocks
    .filter((block) => block.block_type === type)
    .map((block) => ({
      id: block.id,
      assignmentId: block.assignment_id,
      title: block.content,
      done: block.completed,
      scheduledDate: block.scheduled_date ?? null,
      order: block.sort_order,
      confidence: block.confidence,
      sourceText: block.source_text,
    }));
  const preferences = snapshot.user_preferences?.[0]?.values ?? {};
  return {
    courses: (snapshot.courses ?? []).map((course) => ({
      id: course.id,
      name: course.name,
      teacher: course.teacher,
      color: course.color,
      room: course.room,
      schedule: course.schedule,
      pinned: course.pinned,
      sortOrder: course.sort_order,
      archivedAt: course.archived_at,
    })),
    assignments,
    tasks: blockRows("task"),
    deliverables: blockRows("deliverable"),
    requirements: blockRows("requirement"),
    gradingCriteria: blockRows("grading-criterion"),
    resources: [
      ...blockRows("note"),
      ...blockRows("reminder"),
      ...blockRows("unknown"),
    ],
    preferences,
  };
}

export function courseToCloud(course, accountId, existing = {}) {
  return {
    ...existing,
    id: course.id,
    user_id: accountId,
    name: String(course.name ?? "").trim(),
    teacher: String(course.teacher ?? "").trim(),
    color: course.color ?? "blue",
    room: String(course.room ?? ""),
    schedule: Array.isArray(course.schedule) ? course.schedule : [],
    pinned: Boolean(course.pinned),
    sort_order: Number(course.sortOrder) || 0,
    archived_at: course.archivedAt ?? null,
  };
}

export function assignmentToCloud(assignment, accountId, existing = {}) {
  const [dueDate = "", dueTime = ""] = String(assignment.dueAt ?? "").split("T");
  return {
    ...existing,
    id: assignment.id,
    user_id: accountId,
    course_id: assignment.courseId || null,
    title: String(assignment.title ?? "").trim(),
    status: STATUS_TO_CLOUD[assignment.status] ?? "not-started",
    priority: PRIORITY_TO_CLOUD[assignment.priority] ?? "normal",
    due_date: dueDate || null,
    due_time: dueDate && dueTime ? dueTime : null,
    has_time: Boolean(dueDate && dueTime),
    next_action: assignment.nextStepId ?? "",
    progress: Number.isFinite(assignment.actualProgress) ? assignment.actualProgress : null,
    source_type: assignment.originalAnnouncement ? "parser" : "manual",
    completed_at: assignment.completedAt ?? null,
    pinned: Boolean(assignment.pinned),
    sort_order: Number(assignment.sortOrder) || 0,
    original_announcement: assignment.originalAnnouncement ?? "",
    parser_version: assignment.parserVersion || null,
    parser_metadata: {
      warnings: assignment.parserWarnings ?? [],
      sourceSegments: assignment.sourceSegments ?? [],
    },
  };
}

export function assignmentBlockToCloud(block, {
  accountId,
  assignmentId,
  blockType,
  existing = {},
} = {}) {
  return {
    ...existing,
    id: block.id,
    user_id: accountId,
    assignment_id: assignmentId,
    block_type: blockType,
    content: String(block.title ?? block.content ?? "").trim(),
    completed: Boolean(block.done ?? block.completed),
    sort_order: Number(block.order ?? block.sort_order) || 0,
    confidence: block.confidence ?? null,
    source_text: block.sourceText ?? block.source_text ?? null,
    scheduled_date: block.scheduledDate ?? block.scheduled_date ?? null,
  };
}

export { PRIORITY_FROM_CLOUD, PRIORITY_TO_CLOUD, STATUS_FROM_CLOUD, STATUS_TO_CLOUD };
