import { combineDateTime } from "../utils/date.js";
import {
  normalizeCourseResourceLinks,
  normalizeCourseResourceUrl,
} from "../courses/course-resources.js";
import {
  legacyAssignmentToThing,
  thingToLegacyAssignment,
} from "../domain/thing-contract.js";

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

const PARSER_CONTEXT_TEXT_FIELDS = Object.freeze([
  "teacher",
  "platform",
  "topic",
  "filenameRule",
  "penaltyRule",
]);
const PARSER_CONFIDENCE_LEVELS = new Set(["high", "medium", "low"]);

function normalizedExternalUrl(value) {
  const candidate = String(value ?? "").trim();
  if (!candidate || candidate.length > 2_048) {
    throw new TypeError("資源網址格式不正確");
  }
  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new TypeError("資源網址格式不正確");
  }
  if (!["http:", "https:"].includes(parsed.protocol)) {
    throw new TypeError("資源網址只支援 HTTPS 或 HTTP");
  }
  if (parsed.username || parsed.password) {
    throw new TypeError("資源網址不可包含帳號或密碼");
  }
  return parsed.href;
}

function normalizedParserEntity(input, category, maximum = 2_000) {
  const source = input && typeof input === "object" ? input : { value: input };
  const value = String(source.value ?? source.normalizedValue ?? "").trim().slice(0, maximum);
  if (!value) return null;
  const normalizedValue = String(source.normalizedValue ?? value).trim().slice(0, maximum);
  const sourceStart = Number(source.sourceStart);
  const sourceEnd = Number(source.sourceEnd);
  return {
    id: String(source.id ?? "").trim().slice(0, 128) || null,
    value,
    normalizedValue: normalizedValue || value,
    sourceText: String(source.sourceText ?? "").slice(0, 5_000),
    sourceStart: Number.isInteger(sourceStart) && sourceStart >= 0 ? sourceStart : null,
    sourceEnd: Number.isInteger(sourceEnd) && sourceEnd >= 0 ? sourceEnd : null,
    confidence: PARSER_CONFIDENCE_LEVELS.has(source.confidence)
      ? source.confidence
      : "low",
    needsConfirmation: Boolean(source.needsConfirmation),
    category: String(source.category ?? category).trim().slice(0, 80) || category,
  };
}

function normalizedParserMilestone(input) {
  const entity = normalizedParserEntity(input, "milestone");
  if (!entity) return null;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(input?.date ?? ""))
    ? String(input.date)
    : null;
  const time = /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(String(input?.time ?? ""))
    ? String(input.time)
    : null;
  return {
    ...entity,
    date,
    time,
    milestoneType: String(input?.milestoneType ?? "other").trim().slice(0, 80) || "other",
    dateRole: String(input?.dateRole ?? "other").trim().slice(0, 80) || "other",
    sourceTexts: Array.isArray(input?.sourceTexts)
      ? input.sourceTexts.slice(0, 50).map((value) => String(value).slice(0, 5_000))
      : [],
  };
}

export function normalizeParserContext(input = {}) {
  const source = input && typeof input === "object" ? input : {};
  const normalized = {};
  for (const key of PARSER_CONTEXT_TEXT_FIELDS) {
    const entity = normalizedParserEntity(source[key], key);
    if (entity) normalized[key] = entity;
  }
  normalized.urls = (Array.isArray(source.urls) ? source.urls : [])
    .map((item) => {
      const entity = normalizedParserEntity(item, "url", 2_000);
      if (!entity) return null;
      const url = normalizedExternalUrl(entity.value);
      return { ...entity, value: url, normalizedValue: url };
    })
    .filter(Boolean);
  normalized.milestones = (Array.isArray(source.milestones) ? source.milestones : [])
    .map(normalizedParserMilestone)
    .filter(Boolean);
  return normalized;
}

export function repositoryToStateInput(snapshot = {}) {
  const canonicalThings = snapshot.things ?? [];
  const canonicalThingIds = new Set(
    canonicalThings
      .filter((thing) => thing.type === "assignment")
      .map((thing) => thing.id),
  );
  const activeCanonicalAssignments = canonicalThings
    .filter((thing) => thing.type === "assignment" && !thing.deleted_at);
  const canonicalBlocksById = new Map(
    (snapshot.item_blocks ?? []).map((block) => [block.id, block]),
  );
  const blocks = [
    ...(snapshot.assignment_blocks ?? [])
      .filter((block) => (
        !block.deleted_at
        && !canonicalBlocksById.has(block.id)
        && !canonicalThingIds.has(block.assignment_id)
      ))
      .map((block) => ({ ...block, thing_id: block.assignment_id })),
    ...(snapshot.item_blocks ?? []).filter((block) => !block.deleted_at),
  ];
  const blockRows = (type) => blocks
    .filter((block) => block.block_type === type)
    .map((block) => ({
      id: block.id,
      assignmentId: block.thing_id,
      blockType: block.block_type,
      title: block.content,
      done: block.completed,
      scheduledDate: block.scheduled_date ?? null,
      plannedStartTime: block.planned_start_time
        ? String(block.planned_start_time).slice(0, 5)
        : null,
      estimatedMinutes: block.estimated_minutes != null
        && Number.isFinite(Number(block.estimated_minutes))
        ? Math.max(0, Number(block.estimated_minutes))
        : null,
      planOrder: block.plan_order != null && Number.isFinite(Number(block.plan_order))
        ? Math.max(0, Number(block.plan_order))
        : null,
      order: block.sort_order,
      confidence: block.confidence,
      sourceText: block.source_text,
    }));
  const notesByAssignment = new Map();
  const detailsByAssignment = new Map(
    (snapshot.assignment_details ?? [])
      .filter((detail) => !detail.deleted_at)
      .map((detail) => [detail.thing_id, detail]),
  );
  const linksByAssignment = new Map();
  (snapshot.item_links ?? [])
    .filter((link) => !link.deleted_at)
    .sort((left, right) => (left.sort_order ?? 0) - (right.sort_order ?? 0))
    .forEach((link) => {
      const links = linksByAssignment.get(link.thing_id) ?? [];
      links.push({
        id: link.id,
        assignmentId: link.thing_id,
        title: link.label || "作業資源",
        url: link.url,
        kind: "link",
        order: link.sort_order ?? 0,
      });
      linksByAssignment.set(link.thing_id, links);
    });
  const attachmentsByAssignment = new Map();
  (snapshot.item_attachments ?? [])
    .filter((attachment) => !attachment.deleted_at)
    .sort((left, right) => (left.sort_order ?? 0) - (right.sort_order ?? 0))
    .forEach((attachment) => {
      const attachments = attachmentsByAssignment.get(attachment.thing_id) ?? [];
      attachments.push({
        id: attachment.id,
        assignmentId: attachment.thing_id,
        title: attachment.name,
        name: attachment.name,
        kind: "attachment",
        provider: attachment.provider ?? "",
        mediaType: attachment.media_type ?? "",
        sizeBytes: attachment.size_bytes ?? null,
        storagePath: attachment.storage_path ?? "",
        externalUrl: attachment.external_url ?? "",
        url: attachment.external_url ?? "",
        checksum: attachment.checksum ?? "",
        order: attachment.sort_order ?? 0,
      });
      attachmentsByAssignment.set(attachment.thing_id, attachments);
    });
  blockRows("note")
    .sort((left, right) => (left.order ?? 0) - (right.order ?? 0))
    .forEach((note) => {
      const notes = notesByAssignment.get(note.assignmentId) ?? [];
      notes.push(note.title);
      notesByAssignment.set(note.assignmentId, notes);
    });
  const legacyAssignments = (snapshot.assignments ?? [])
    .filter((assignment) => !assignment.deleted_at && !canonicalThingIds.has(assignment.id))
    .map((assignment) => ({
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
      notes: (notesByAssignment.get(assignment.id) ?? []).join("\n"),
      originalAnnouncement: assignment.original_announcement ?? "",
      parserVersion: assignment.parser_version ?? "",
      parserWarnings: assignment.parser_metadata?.warnings ?? [],
      sourceSegments: assignment.parser_metadata?.sourceSegments ?? [],
      parserContext: normalizeParserContext(assignment.parser_metadata?.context),
    }));
  const canonicalAssignments = activeCanonicalAssignments.map((thing) => {
    const legacy = thingToLegacyAssignment(thing);
    const detail = detailsByAssignment.get(thing.id) ?? {};
    const legacyPayload = thing.legacy_payload && typeof thing.legacy_payload === "object"
      ? thing.legacy_payload
      : {};
    const parserMetadata = legacyPayload.parser_metadata
      && typeof legacyPayload.parser_metadata === "object"
      ? legacyPayload.parser_metadata
      : {};
    return {
      ...legacy,
      nextStepId: legacyPayload.next_action ?? "",
      description: "",
      notes: (notesByAssignment.get(thing.id) ?? []).join("\n") || thing.notes || "",
      originalAnnouncement: thing.source_text ?? "",
      parserVersion: legacyPayload.parser_version ?? "",
      parserWarnings: parserMetadata.warnings ?? [],
      sourceSegments: parserMetadata.sourceSegments ?? [],
      parserContext: normalizeParserContext(
        legacyPayload.parser_context ?? parserMetadata.context,
      ),
      assignmentType: detail.assignment_type ?? "",
      suggestedStartDate: detail.suggested_start_date ?? null,
      actualStartDate: detail.actual_start_date ?? null,
      estimatedMinutes: detail.estimated_minutes ?? null,
      actualMinutes: detail.actual_minutes ?? null,
      submissionPlatform: detail.submission_platform ?? "",
      submissionUrl: detail.submission_url ?? "",
      deliverySpecification: detail.delivery_specification ?? "",
      filenameRule: detail.filename_rule ?? "",
      penaltyRule: detail.penalty_rule ?? "",
      isGroupAssignment: Boolean(detail.is_group_assignment),
      internalDueDate: detail.internal_due_date ?? null,
      internalDueTime: detail.internal_due_time
        ? String(detail.internal_due_time).slice(0, 5)
        : null,
      groupDetails: detail.group_details && typeof detail.group_details === "object"
        ? structuredClone(detail.group_details)
        : {},
    };
  });
  const assignments = [...canonicalAssignments, ...legacyAssignments];
  const preferences = (snapshot.user_preferences ?? [])
    .find((preference) => !preference.deleted_at)?.values ?? {};
  return {
    courses: (snapshot.courses ?? []).filter((course) => !course.deleted_at).map((course) => ({
      id: course.id,
      name: course.name,
      teacher: course.teacher,
      color: course.color,
      room: course.room,
      schedule: course.schedule,
      pinned: course.pinned,
      sortOrder: course.sort_order,
      archivedAt: course.archived_at,
      semesterId: course.semester_id ?? null,
      credits: course.credits ?? null,
      platformName: course.platform_name ?? "",
      platformUrl: normalizeCourseResourceUrl(course.platform_url),
      commonLinks: normalizeCourseResourceLinks(course.common_links),
      notes: String(course.notes ?? ""),
    })),
    assignments,
    tasks: blockRows("task"),
    deliverables: blockRows("deliverable"),
    requirements: blockRows("requirement"),
    gradingCriteria: blockRows("grading-criterion"),
    resources: [
      ...[...linksByAssignment.values()].flat(),
      ...[...attachmentsByAssignment.values()].flat(),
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
    semester_id: course.semesterId ?? null,
    credits: course.credits === "" || course.credits == null
      ? null
      : Number(course.credits),
    platform_name: String(course.platformName ?? "").trim(),
    platform_url: normalizeCourseResourceUrl(course.platformUrl) || null,
    common_links: normalizeCourseResourceLinks(course.commonLinks),
    notes: String(course.notes ?? "").trim().slice(0, 5000),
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
      context: normalizeParserContext(assignment.parserContext),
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

export function assignmentToThing(assignment, accountId, existing = {}) {
  const normalized = legacyAssignmentToThing(assignment, {
    accountId,
    now: assignment.updatedAt || existing.updated_at || new Date().toISOString(),
  });
  return {
    ...existing,
    ...normalized,
    legacy_source_type: existing.legacy_source_type ?? null,
    legacy_source_id: existing.legacy_source_id ?? null,
    legacy_payload: {
      ...(existing.legacy_payload && typeof existing.legacy_payload === "object"
        ? existing.legacy_payload
        : {}),
      next_action: assignment.nextStepId ?? "",
      progress: Number.isFinite(assignment.actualProgress) ? assignment.actualProgress : null,
      parser_version: assignment.parserVersion || null,
      parser_metadata: {
        warnings: assignment.parserWarnings ?? [],
        sourceSegments: assignment.sourceSegments ?? [],
      },
      parser_context: normalizeParserContext(assignment.parserContext),
    },
  };
}

export function assignmentDetailToCloud(assignment, accountId, existing = {}) {
  return {
    ...existing,
    id: assignment.id,
    user_id: accountId,
    thing_id: assignment.id,
    assignment_type: assignment.assignmentType ?? existing.assignment_type ?? null,
    suggested_start_date:
      assignment.suggestedStartDate ?? existing.suggested_start_date ?? null,
    actual_start_date: assignment.actualStartDate ?? existing.actual_start_date ?? null,
    estimated_minutes: assignment.estimatedMinutes ?? existing.estimated_minutes ?? null,
    actual_minutes: assignment.actualMinutes ?? existing.actual_minutes ?? null,
    submission_platform:
      assignment.submissionPlatform ?? existing.submission_platform ?? null,
    submission_url: assignment.submissionUrl ?? existing.submission_url ?? null,
    delivery_specification:
      assignment.deliverySpecification ?? existing.delivery_specification ?? null,
    filename_rule: assignment.filenameRule ?? existing.filename_rule ?? null,
    penalty_rule: assignment.penaltyRule ?? existing.penalty_rule ?? null,
    is_group_assignment:
      assignment.isGroupAssignment ?? existing.is_group_assignment ?? false,
    internal_due_date: assignment.internalDueDate ?? existing.internal_due_date ?? null,
    internal_due_time: assignment.internalDueTime ?? existing.internal_due_time ?? null,
    group_details: assignment.groupDetails && typeof assignment.groupDetails === "object"
      ? structuredClone(assignment.groupDetails)
      : existing.group_details && typeof existing.group_details === "object"
        ? structuredClone(existing.group_details)
        : {},
  };
}

export function itemBlockToCloud(block, {
  accountId,
  thingId,
  blockType,
  existing = {},
} = {}) {
  return {
    ...existing,
    id: block.id,
    user_id: accountId,
    thing_id: thingId,
    block_type: blockType,
    content: String(block.title ?? block.content ?? "").trim(),
    completed: Boolean(block.done ?? block.completed),
    scheduled_date: block.scheduledDate ?? block.scheduled_date ?? null,
    planned_start_time: Object.hasOwn(block, "plannedStartTime")
      ? block.plannedStartTime
      : block.planned_start_time ?? existing.planned_start_time ?? null,
    plan_order: Object.hasOwn(block, "planOrder")
      ? block.planOrder
      : block.plan_order ?? existing.plan_order ?? null,
    estimated_minutes: block.estimatedMinutes ?? existing.estimated_minutes ?? null,
    actual_minutes: block.actualMinutes ?? existing.actual_minutes ?? null,
    sort_order: Number(block.order ?? block.sort_order) || 0,
    confidence: block.confidence ?? null,
    source_text: block.sourceText ?? block.source_text ?? null,
    legacy_source_type: existing.legacy_source_type ?? null,
    legacy_source_id: existing.legacy_source_id ?? null,
  };
}

export function itemLinkToCloud(link, {
  accountId,
  thingId,
  existing = {},
} = {}) {
  return {
    ...existing,
    id: link.id,
    user_id: accountId,
    thing_id: thingId,
    label: String(link.title ?? link.label ?? "").trim() || null,
    url: normalizedExternalUrl(link.url),
    sort_order: Number(link.order ?? link.sort_order) || 0,
  };
}

export function itemAttachmentToCloud(attachment, {
  accountId,
  thingId,
  existing = {},
} = {}) {
  const externalUrl = attachment.externalUrl ?? attachment.external_url ?? attachment.url;
  return {
    ...existing,
    id: attachment.id,
    user_id: accountId,
    thing_id: thingId,
    name: String(attachment.name ?? attachment.title ?? "").trim().slice(0, 240),
    media_type: String(attachment.mediaType ?? attachment.media_type ?? "").trim().slice(0, 120) || null,
    size_bytes: attachment.sizeBytes ?? attachment.size_bytes ?? null,
    storage_path: attachment.storagePath ?? attachment.storage_path ?? existing.storage_path ?? null,
    external_url: externalUrl ? normalizedExternalUrl(externalUrl) : null,
    checksum: attachment.checksum ?? existing.checksum ?? null,
    sort_order: Number(attachment.order ?? attachment.sort_order) || 0,
  };
}

export { PRIORITY_FROM_CLOUD, PRIORITY_TO_CLOUD, STATUS_FROM_CLOUD, STATUS_TO_CLOUD };
