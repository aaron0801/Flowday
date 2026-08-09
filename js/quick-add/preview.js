import { normalizeThingEntity } from "../domain/thing-contract.js";
import { stablePlanId } from "../inbox/conversion-plan.js";
import { parseAssignmentText } from "../parser/assignment-parser.js";
import { applyParserPersonalization } from "../parser/personalization.js";
import { localDateKey } from "../utils/date.js";

function detectedTargetType(text) {
  if (/(?:期中考|期末考|考試|小考|測驗)/.test(text)) return "exam";
  if (/(?:提醒我|記得要|記得在)/.test(text)) return "reminder";
  return "assignment";
}

function detectedEstimatedMinutes(text) {
  const match = String(text ?? "").match(/(?:預估|大約|約)?\s*(\d+(?:\.\d+)?)\s*(小時|分鐘)/i);
  if (match) {
    const value = Number(match[1]);
    if (!Number.isFinite(value) || value <= 0) return null;
    return Math.min(24 * 60, Math.round(match[2] === "小時" ? value * 60 : value));
  }
  const chineseValue = (source) => {
    const digits = { 一: 1, 二: 2, 兩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
    if (source === "十") return 10;
    if (source.includes("十")) {
      const [tens, units] = source.split("十");
      return (tens ? digits[tens] : 1) * 10 + (units ? digits[units] : 0);
    }
    return digits[source] ?? null;
  };
  const chineseHours = String(text ?? "").match(
    /(?:預估|大約|約)?\s*([一二兩三四五六七八九十]{1,3})(?:個)?(半)?\s*小時/,
  );
  if (chineseHours) {
    const hours = chineseValue(chineseHours[1]);
    if (hours) return Math.min(24 * 60, hours * 60 + (chineseHours[2] ? 30 : 0));
  }
  if (/(?:預估|大約|約)?\s*半(?:個)?小時/.test(String(text ?? ""))) return 30;
  const chineseMinutes = String(text ?? "").match(
    /(?:預估|大約|約)?\s*([一二兩三四五六七八九十]{1,3})\s*分鐘/,
  );
  const minutes = chineseMinutes ? chineseValue(chineseMinutes[1]) : null;
  return minutes ? Math.min(24 * 60, minutes) : null;
}

function detectedPriority(text) {
  const value = String(text ?? "");
  if (/(?:非常緊急|最優先|最高優先|立刻|critical)/i.test(value)) return "critical";
  if (/(?:緊急|重要|高優先|urgent)/i.test(value)) return "high";
  if (/(?:不急|低優先)/i.test(value)) return "low";
  return "normal";
}

function matchingCourseId(candidate, courses) {
  const direct = courses.find((course) => String(course?.id ?? "") === String(candidate ?? ""));
  if (direct) return direct.id;
  const normalized = String(candidate ?? "")
    .normalize("NFKC")
    .replace(/(?:課程|課)$/u, "")
    .trim()
    .toLocaleLowerCase("zh-Hant");
  if (!normalized) return null;
  const match = courses.find((course) => {
    const name = String(course?.name ?? "")
      .normalize("NFKC")
      .replace(/(?:課程|課)$/u, "")
      .trim()
      .toLocaleLowerCase("zh-Hant");
    return name && (name === normalized || name.includes(normalized) || normalized.includes(name));
  });
  return match?.id ?? null;
}

function entityValue(entity) {
  return String(entity?.normalizedValue ?? entity?.value ?? "").trim();
}

function warningCodes(parsed) {
  const codes = new Set(parsed.warnings.map((warning) => warning.code));
  for (const assignment of parsed.assignments) {
    for (const warning of assignment.warnings ?? []) codes.add(warning.code);
  }
  return [...codes];
}

function makeDraftThing({
  id,
  accountId,
  text,
  title,
  targetType,
  parsed,
  now,
}) {
  const first = parsed.assignments[0];
  const date = entityValue(first?.dueDate);
  const time = entityValue(first?.dueTime);
  const status = parsed.normalizedText ? "inbox" : "inbox";
  const type = parsed.shouldCreate && first ? "draft" : "inbox-item";
  const base = {
    id,
    user_id: accountId,
    title: title || (text ? "待整理內容" : "空白草稿"),
    type,
    status,
    source: "quick-add",
    source_text: text || null,
    notes: null,
    client_mutation_id: stablePlanId("flowday-quick-add-mutation-v1", id),
  };
  if (targetType === "assignment") {
    base.due_date = date || null;
    base.due_time = date ? time || null : null;
  } else {
    base.start_date = date || null;
    base.start_time = date ? time || null : null;
    base.all_day = Boolean(date && !time);
  }
  return normalizeThingEntity(base, {
    accountId,
    now,
    generateId: () => id,
  });
}

/**
 * Quick Add 僅協調既有 Parser，產生可編輯預覽；不執行任何寫入。
 */
export function createQuickAddPreview(input, {
  accountId = "local-preview",
  reference = new Date(),
  now = new Date().toISOString(),
  courses = [],
  assignments = [],
  preferences = {},
} = {}) {
  const rawText = String(input ?? "");
  const parsed = applyParserPersonalization(parseAssignmentText(rawText, {
    reference,
    courses,
    assignments,
  }), rawText, {
    courses,
    courseAliases: preferences.courseAliases,
    parserPersonalRules: preferences.parserPersonalRules,
  });
  const normalizedText = parsed.normalizedText;
  const first = parsed.assignments[0] ?? null;
  const targetType = detectedTargetType(normalizedText);
  const title = entityValue(first?.title);
  const courseCandidate = entityValue(first?.courseCandidate);
  const courseId = matchingCourseId(courseCandidate || normalizedText, courses);
  const codes = warningCodes(parsed);
  const multiple = parsed.assignments.length > 1 || codes.includes("multiple-assignments");
  const ambiguousDate = codes.includes("multiple-dates")
    || codes.includes("class-date-unavailable");
  const isExistingChange = ["update", "postpone", "cancel"].includes(parsed.intent.type);
  const existingMatches = Object.freeze([...(parsed.existingAssignmentMatches ?? [])]);
  const requiresExistingSelection = isExistingChange && existingMatches.length !== 1;
  const targetNeedsDate = ["exam", "reminder"].includes(targetType);
  const enoughInformation = Boolean(
    normalizedText
    && first
    && title
    && parsed.shouldCreate
    && !multiple
    && !ambiguousDate
    && (!targetNeedsDate || entityValue(first.dueDate))
    && !requiresExistingSelection,
  );
  const disposition = !normalizedText
    ? "empty"
    : enoughInformation
      ? "review"
      : "inbox";
  const id = stablePlanId(
    "flowday-quick-add-preview-v1",
    accountId,
    normalizedText,
    localDateKey(reference),
  );
  const draftThing = Object.freeze(makeDraftThing({
    id,
    accountId,
    text: parsed.rawText.slice(0, 5_000),
    title,
    targetType,
    parsed,
    now,
  }));

  const warnings = [...parsed.warnings];
  if (multiple) {
    warnings.push({
      code: "quick-add-multiple-items",
      message: "內容可能包含多筆事項，請先分開確認。",
      severity: "warning",
    });
  }
  if (requiresExistingSelection) {
    warnings.push({
      code: "quick-add-existing-selection-required",
      message: existingMatches.length
        ? "請先選擇要更新的既有作業。"
        : "找不到可安全更新的既有作業，內容已保留在收件匣。",
      severity: "warning",
    });
  }

  return Object.freeze({
    id,
    disposition,
    canConfirm: disposition === "review",
    targetType,
    operation: isExistingChange ? parsed.intent.type : "create",
    draftThing,
    parsed,
    editable: Object.freeze({
      title,
      courseCandidate,
      courseId,
      date: entityValue(first?.dueDate),
      time: entityValue(first?.dueTime),
      estimatedMinutes: detectedEstimatedMinutes(normalizedText),
      priority: detectedPriority(normalizedText),
      notes: "",
    }),
    existingMatches,
    selectedExistingThingId: existingMatches.length === 1
      ? existingMatches[0].assignmentId
      : null,
    warnings: Object.freeze(warnings),
  });
}
