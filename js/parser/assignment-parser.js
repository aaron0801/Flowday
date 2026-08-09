import { calculateConfidence } from "./confidence.js";
import { resolveConflicts } from "./conflicts.js";
import { parseDateEntities, parseTimeEntity } from "./date-parser.js";
import { deduplicateResults } from "./deduplicate.js";
import {
  extractAssignmentContext,
  normalizeEntities as normalizeExtractedEntities,
  extractEntities,
} from "./extractor.js";
import { normalizeInput } from "./normalize.js";
import { MAX_SOURCE_LENGTH, PARSER_VERSION } from "./parser-version.js";
import { buildReviewModel, buildWarnings } from "./review-model.js";
import { classifySegments } from "./classifier.js";
import { detectMultipleAssignments, splitIntoSegments } from "./segmenter.js";
import { parseCourseCandidate, parseTitle } from "./title-parser.js";
import {
  detectAnnouncementIntent,
  matchExistingAssignments,
} from "./intent-parser.js";

function parseOneAssignment(text, options, index, context, shared = null) {
  const normalized = normalizeInput(text);
  const segments = classifySegments(splitIntoSegments(normalized));
  const parsedCourseCandidate = parseCourseCandidate(normalized.text, options.courses);
  const courseCandidate = (
    !parsedCourseCandidate.value
    && !parsedCourseCandidate.label
    && (shared?.courseCandidate?.value || shared?.courseCandidate?.label)
  ) ? structuredClone(shared.courseCandidate) : parsedCourseCandidate;
  const title = parseTitle(normalized.text, courseCandidate);
  const dates = parseDateEntities(normalized.text, options.reference);
  const times = parseTimeEntity(normalized.text);
  const extracted = normalizeExtractedEntities(extractEntities(normalized.text, segments));
  const contextEntities = extractAssignmentContext(normalized.text, dates, times.dueTime);
  if (shared?.contextEntities) {
    for (const key of ["teacher", "platform", "topic", "filenameRule", "penaltyRule"]) {
      if (!contextEntities[key]?.value && shared.contextEntities[key]?.value) {
        contextEntities[key] = structuredClone(shared.contextEntities[key]);
      }
    }
    if (!contextEntities.urls.length && shared.contextEntities.urls.length) {
      contextEntities.urls = structuredClone(shared.contextEntities.urls);
    }
  }
  const uniqueItems = (items) => items.map((item) => ({
    ...item,
    id: `parsed-${index + 1}-${item.id}`,
  }));
  const assignment = {
    id: `parsed-assignment-${index + 1}`,
    title,
    courseCandidate,
    dueDate: dates.dueDate,
    dueTime: times.dueTime,
    tasks: deduplicateResults(uniqueItems(extracted.tasks)),
    deliverables: deduplicateResults(uniqueItems(extracted.deliverables)),
    requirements: deduplicateResults(uniqueItems(extracted.requirements)),
    gradingCriteria: deduplicateResults(uniqueItems(extracted.gradingCriteria)),
    notes: deduplicateResults(uniqueItems(extracted.notes)),
    reminders: deduplicateResults(uniqueItems(extracted.reminders)),
    unknown: deduplicateResults(uniqueItems(extracted.unknown)),
    ...contextEntities,
    secondaryDates: dates.secondaryDates,
    sourceSegments: segments,
    warnings: [...dates.warnings, ...times.warnings],
    confidence: "low",
    needsConfirmation: true,
    nextTaskId: null,
  };
  const orderedTask = assignment.tasks.find((task) => task.isOrderedFirst);
  assignment.nextTaskId = orderedTask?.id ?? null;

  const resolved = resolveConflicts(assignment);
  resolved.warnings = buildWarnings(resolved, context);
  resolved.confidence = calculateConfidence(resolved);
  resolved.needsConfirmation =
    resolved.confidence !== "high"
    || resolved.warnings.some((warning) => warning.severity === "warning")
    || [
      resolved.title,
      resolved.courseCandidate,
      resolved.dueDate,
      resolved.dueTime,
      resolved.teacher,
      resolved.platform,
      resolved.topic,
      resolved.filenameRule,
      resolved.penaltyRule,
      ...resolved.tasks,
      ...resolved.deliverables,
      ...resolved.requirements,
      ...resolved.gradingCriteria,
      ...resolved.unknown,
      ...resolved.urls,
      ...resolved.milestones,
    ].some((item) => item.needsConfirmation);
  return resolved;
}

export function parseAssignmentText(source, {
  reference = new Date(),
  courses = [],
  assignments: existingAssignments = [],
} = {}) {
  const normalized = normalizeInput(source);
  const intent = detectAnnouncementIntent(normalized.text);
  const detection = detectMultipleAssignments(normalized);
  const parseOptions = { reference, courses };
  const shared = detection.multiple
    ? {
        courseCandidate: parseCourseCandidate(normalized.text, courses),
        contextEntities: extractAssignmentContext(
          normalized.text,
          { candidates: [] },
          { value: "" },
        ),
      }
    : null;
  const shouldCreate = !["course-notice", "school-notice", "reminder", "unknown"].includes(intent.type)
    || /(?:作業|報告|簡報|模型|作品|繳交|上傳)/.test(normalized.text);
  const assignments = normalized.text
    ? detection.groups.map((group, index) => parseOneAssignment(group, parseOptions, index, {
        multiple: detection.multiple,
        truncated: normalized.truncated,
      }, shared))
    : [];
  const warnings = [];
  if (!normalized.text) {
    warnings.push({ code: "empty-source", message: "沒有可整理的內容。", severity: "warning" });
  }
  if (detection.multiple) {
    warnings.push({
      code: "multiple-assignments",
      message: `看起來包含 ${assignments.length} 份作業。`,
      severity: "warning",
    });
  }
  if (normalized.truncated) {
    warnings.push({
      code: "source-truncated",
      message: `內容超過 ${MAX_SOURCE_LENGTH} 字。`,
      severity: "warning",
    });
  }
  if (!shouldCreate && normalized.text) {
    warnings.push({
      code: `${intent.type}-without-assignment`,
      message: intent.type === "school-notice"
        ? "這段內容較像校務通知，請先確認是否需要建立作業。"
        : intent.type === "course-notice"
          ? "這段內容較像課程通知，請先確認是否需要建立作業。"
          : intent.type === "reminder"
            ? "這段內容較像個人提醒，可保留並手動選擇要建立的類型。"
            : "沒有找到明確可建立的作業內容。",
      severity: "warning",
    });
  }

  const result = {
    parserVersion: PARSER_VERSION,
    rawText: normalized.rawText,
    normalizedText: normalized.text,
    sourceType: normalized.sourceType,
    assignments,
    warnings,
    globalConfidence:
      !assignments.length || assignments.some((assignment) => assignment.confidence === "low")
        ? "low"
        : assignments.every((assignment) => assignment.confidence === "high")
          ? "high"
          : "medium",
    createdAt: new Date().toISOString(),
    truncated: normalized.truncated,
    intent,
    shouldCreate,
  };
  result.existingAssignmentMatches = matchExistingAssignments(
    assignments,
    existingAssignments.filter((assignment) => assignment.status !== "已完成"),
  );
  if (["update", "postpone", "cancel"].includes(intent.type)
    && assignments.length
    && !result.existingAssignmentMatches.length) {
    result.warnings.push({
      code: "existing-assignment-not-found",
      message: "這看起來是既有作業的變更，但沒有找到明確對應作業，請先確認。",
      severity: "warning",
    });
  }
  result.reviewModel = buildReviewModel(result);
  return result;
}

export {
  buildReviewModel,
  buildWarnings,
  calculateConfidence,
  classifySegments,
  deduplicateResults,
  detectMultipleAssignments,
  extractEntities,
  extractAssignmentContext,
  normalizeInput,
  normalizeExtractedEntities as normalizeEntities,
  parseDateEntities,
  resolveConflicts,
  splitIntoSegments,
};
