import {
  DELIVERY_MARKERS,
  GRADING_MARKERS,
  NOISE_PATTERNS,
  REMINDER_MARKERS,
  REQUIREMENT_MARKERS,
  TASK_MARKERS,
} from "./dictionaries.js";
import { makeEntity, normalizeTaskValue, normalizeValue } from "./entity-normalizer.js";
import { expandEnumerations } from "./enumeration.js";
import { isNegatedInstruction } from "./intent-parser.js";

function includesAny(value, markers) {
  return markers.some((marker) => value.includes(marker));
}

function sourcePosition(text, sourceText, fallback = 0) {
  const sourceStart = text.indexOf(sourceText, Math.max(0, fallback));
  return {
    sourceStart,
    sourceEnd: sourceStart < 0 ? -1 : sourceStart + sourceText.length,
  };
}

function instructionClauseAt(text, start) {
  const before = text.slice(0, start);
  const after = text.slice(start);
  const boundaryBefore = Math.max(
    before.lastIndexOf("，"),
    before.lastIndexOf(","),
    before.lastIndexOf("。"),
    before.lastIndexOf("；"),
    before.lastIndexOf(";"),
    before.lastIndexOf("\n"),
  );
  const boundaryOffsets = ["，", ",", "。", "；", ";", "\n"]
    .map((marker) => after.indexOf(marker))
    .filter((index) => index >= 0);
  const boundaryAfter = boundaryOffsets.length ? Math.min(...boundaryOffsets) : after.length;
  return text.slice(boundaryBefore + 1, start + boundaryAfter);
}

function instructionClauses(text) {
  return [...text.matchAll(/[^，,。；;\n]+/g)]
    .map((match) => ({ text: match[0].trim(), sourceStart: match.index }))
    .filter((clause) => clause.text);
}

function listEntity({
  id,
  value,
  sourceText,
  text,
  category,
  confidence = "high",
  needsConfirmation = false,
  normalize = normalizeValue,
}) {
  return makeEntity({
    id,
    value: normalize(value),
    normalizedValue: normalize(value),
    sourceText,
    ...sourcePosition(text, sourceText),
    confidence,
    needsConfirmation,
    category,
  });
}

function taskPhrases(segment) {
  const text = segment.normalizedValue;
  const phrases = [];
  const ordered = text.match(/(?:請先|首先|第一步|優先)\s*(.+)$/);
  if (ordered) {
    const value = ordered[1].replace(/(?:需繳交|繳交|需附|截止).*$/g, "");
    return expandEnumerations(value).filter((item) => !isNegatedInstruction(item)).map((item, index) => ({
      value: item,
      sourceText: item,
      ordered: index === 0,
      inferred: !includesAny(item, TASK_MARKERS),
    }));
  }

  const include = text.match(/包含\s*(.+)$/);
  if (include && !includesAny(text.slice(0, include.index), ["繳交", "交件", "需附", "提供"])) {
    if (/^(?:本次)?內容包含/.test(text) && /(?:一張|[二三四五六七八九十]\s*張|原始檔|展示海報|\d+\s*字)/.test(text)) {
      return [];
    }
    return expandEnumerations(include[1]).filter((item) => !isNegatedInstruction(item)).map((item) => ({
      value: item,
      sourceText: item,
      ordered: false,
      inferred: !includesAny(item, TASK_MARKERS),
    }));
  }

  const actionPattern = /(?:製作|完成|拍攝|撰寫|整理|準備|購買|列印|練習|查找|蒐集|上傳)[^，,。；;\n]*/g;
  for (const match of text.matchAll(actionPattern)) {
    if (isNegatedInstruction(instructionClauseAt(text, match.index))) continue;
    const value = match[0]
      .replace(/(?:並)?(?:於|在)?\s*(?:今天|明天|後天|本週|下週|\d{1,4}[年/-]\d{1,2}).*$/g, "")
      .replace(/(?:需繳交|繳交|需附|提供).*$/g, "")
      .trim();
    if (
      !value
      || /^完成(?:繳交|交件)?$/.test(value)
      || /^上傳(?:至|到)\s*(?:Moodle|課程平台|https?:)/i.test(value)
      || /^(?:上傳|繳交).*(?:PDF|檔|照片|模型|報告|簡報)$/.test(value)
    ) continue;
    phrases.push({ value, sourceText: match[0], ordered: false, inferred: false });
  }
  return phrases;
}

function extractTasks(text, segments) {
  const tasks = [];
  let sequence = 0;
  for (const segment of segments) {
    if (segment.category === "noise") continue;
    for (const phrase of taskPhrases(segment)) {
      const normalized = normalizeTaskValue(phrase.value);
      if (!normalized || normalized.length > 80) continue;
      tasks.push(listEntity({
        id: `task-${++sequence}`,
        value: normalized,
        sourceText: phrase.sourceText,
        text,
        category: "task",
        confidence: phrase.inferred ? "medium" : "high",
        needsConfirmation: phrase.inferred,
        normalize: normalizeTaskValue,
      }));
      tasks.at(-1).isOrderedFirst = phrase.ordered;
    }
  }
  return tasks;
}

function deliveryPhrases(segment) {
  const text = segment.normalizedValue;
  const values = [];
  for (const clause of instructionClauses(text)) {
    if (isNegatedInstruction(clause.text)) continue;
    const markerPattern = new RegExp(`(?:${DELIVERY_MARKERS.join("|")})\\s*([^。；;\\n]+)`, "g");
    for (const match of clause.text.matchAll(markerPattern)) {
      const content = match[1]
        .replace(/(?:截止|請先|不得|不超過|至少|格式|尺寸|檔名|比例).*$/g, "")
        .trim();
      for (const item of expandEnumerations(content)) {
        const value = item
          .replace(/^(?:需|要|請)?(?:附上|提供|包含|上傳|繳交|交)\s*/, "")
          .replace(/(?:以前|之前|前)$/g, "")
          .trim();
        if (value && !/^(?:至|到)\s*(?:Moodle|課程平台|https?:)/i.test(value)) {
          values.push({ value, sourceText: item });
        }
      }
    }
  }
  for (const match of text.matchAll(/(?:繳交內容|交件內容|本次內容)\s*(?:包含|為|[:：])\s*([^。；;\n]+)/g)) {
    for (const item of expandEnumerations(match[1])) {
      const value = item.trim();
      if (value) values.push({ value, sourceText: item });
    }
  }
  return values;
}

function extractDeliverables(text, segments) {
  const deliverables = [];
  let sequence = 0;
  for (const segment of segments) {
    if (segment.category === "noise") continue;
    for (const phrase of deliveryPhrases(segment)) {
      const value = normalizeValue(phrase.value);
      if (!value || /^(?:今天|明天|後天|本週|下週|月底)$/.test(value)) continue;
      deliverables.push(listEntity({
        id: `deliverable-${++sequence}`,
        value,
        sourceText: phrase.sourceText,
        text,
        category: "deliverable",
      }));
    }
  }
  if (/心得\s*至少/.test(text) && !deliverables.some((item) => /心得/.test(item.normalizedValue))) {
    const sourceText = text.match(/心得\s*至少[^，,。；;\n]*/)?.[0] ?? "心得";
    deliverables.push(listEntity({
      id: `deliverable-${++sequence}`,
      value: "學習心得",
      sourceText,
      text,
      category: "deliverable",
      confidence: "medium",
      needsConfirmation: true,
    }));
  }
  return deliverables;
}

function extractRequirements(text, segments) {
  const requirements = [];
  let sequence = 0;
  for (const segment of segments) {
    const clauses = segment.normalizedValue.split(/[，,]/);
    for (const clause of clauses) {
      if (!includesAny(clause, REQUIREMENT_MARKERS) && !/(?:統一)?命名(?:為|格式)/.test(clause)) continue;
      const pieces = clause.split(/[，,](?=\s*(?:心得|PDF|檔|字數|尺寸|比例|不得|至少|不超過|必須))/);
      for (const piece of pieces) {
        const value = normalizeValue(piece);
        if (!value || includesAny(value, GRADING_MARKERS)) continue;
        requirements.push(listEntity({
          id: `requirement-${++sequence}`,
          value,
          sourceText: piece.trim(),
          text,
          category: "requirement",
        }));
      }
    }
  }
  return requirements;
}

function extractGradingCriteria(text, segments) {
  const criteria = [];
  let sequence = 0;
  for (const segment of segments) {
    if (!includesAny(segment.normalizedValue, GRADING_MARKERS)) continue;
    const content = segment.normalizedValue.replace(/^.*?(?:評分重點|評分|配分|成績|會看|評量|占比)\s*[:：]?/, "");
    for (const item of expandEnumerations(content)) {
      if (!item) continue;
      criteria.push(listEntity({
        id: `criterion-${++sequence}`,
        value: item,
        sourceText: item,
        text,
        category: "gradingCriterion",
      }));
    }
  }
  return criteria;
}

function extractNotes(text, segments) {
  const notes = [];
  const reminders = [];
  const unknown = [];
  let sequence = 0;
  for (const segment of segments) {
    const value = segment.normalizedValue;
    if (NOISE_PATTERNS.some((pattern) => pattern.test(value))) continue;
    const directionNote = value.match(/至少\s*準備[^，,。；;\n]{1,32}方向/);
    if (directionNote) {
      notes.push(listEntity({
        id: `note-${++sequence}`,
        value: directionNote[0],
        sourceText: directionNote[0],
        text,
        category: "note",
        confidence: "high",
      }));
    }
    if (/^(?:備註|注意)\s*[:：]/.test(value)) {
      notes.push(listEntity({
        id: `note-${++sequence}`,
        value: value.replace(/^(?:備註|注意)\s*[:：]\s*/, ""),
        sourceText: value,
        text,
        category: "note",
        confidence: "high",
      }));
      continue;
    }
    if (includesAny(value, REMINDER_MARKERS) && !/^[^，,:：]{1,10}老師提醒\s*[:：]/.test(value)) {
      reminders.push(listEntity({
        id: `reminder-${++sequence}`,
        value,
        sourceText: value,
        text,
        category: "reminder",
        confidence: "medium",
        needsConfirmation: true,
      }));
      continue;
    }
    const recognized =
      segment.category !== "unknown"
      || /(?:作業|題目|主題|報告|模型|簡報|提案|海報|展板|心得|作品|口說|影片|小考|考試|測驗)/.test(value)
      || /^(?:【[^】]+】|Due\s*:|Upload\s*:)/i.test(value);
    if (!recognized && value.length > 1) {
      unknown.push(listEntity({
        id: `unknown-${++sequence}`,
        value,
        sourceText: value,
        text,
        category: "unknown",
        confidence: "low",
        needsConfirmation: true,
      }));
    }
  }
  return { notes, reminders, unknown };
}

export function extractEntities(text, segments) {
  return {
    tasks: extractTasks(text, segments),
    deliverables: extractDeliverables(text, segments),
    requirements: extractRequirements(text, segments),
    gradingCriteria: extractGradingCriteria(text, segments),
    ...extractNotes(text, segments),
  };
}

export function normalizeEntities(entities) {
  return Object.fromEntries(
    Object.entries(entities).map(([key, values]) => [
      key,
      values.map((item) => ({ ...item, normalizedValue: normalizeValue(item.normalizedValue) })),
    ]),
  );
}

function emptyContextEntity(id, category) {
  return makeEntity({
    id,
    value: "",
    normalizedValue: "",
    confidence: "low",
    needsConfirmation: false,
    category,
  });
}

function matchedContextEntity(text, match, id, category, value = match?.[1] ?? "", extra = {}) {
  if (!match || !String(value).trim()) return emptyContextEntity(id, category);
  const normalized = String(value).trim();
  const sourceText = match[0];
  return makeEntity({
    id,
    value: normalized,
    normalizedValue: normalized,
    sourceText,
    sourceStart: match.index,
    sourceEnd: match.index + sourceText.length,
    confidence: "high",
    needsConfirmation: false,
    category,
    ...extra,
  });
}

function milestoneTypeFor(text, candidate) {
  const beforeText = text.slice(0, candidate.sourceStart);
  const afterText = text.slice(candidate.sourceEnd);
  const boundaryBefore = Math.max(
    beforeText.lastIndexOf("。"),
    beforeText.lastIndexOf("；"),
    beforeText.lastIndexOf(";"),
    beforeText.lastIndexOf("，"),
    beforeText.lastIndexOf(","),
    beforeText.lastIndexOf("\n"),
  );
  const offsets = ["。", "；", ";", "，", ",", "\n"]
    .map((marker) => afterText.indexOf(marker))
    .filter((index) => index >= 0);
  const boundaryAfter = offsets.length ? Math.min(...offsets) : afterText.length;
  const context = text.slice(boundaryBefore + 1, candidate.sourceEnd + boundaryAfter);
  if (candidate.role === "dueDate") return "deadline";
  if (candidate.role === "oldDate") return "superseded";
  if (candidate.role === "announcementDate") return "announcement";
  if (candidate.role === "discussionDate" || /(?:討論|初稿|草圖)/.test(context)) return "discussion";
  if (candidate.role === "critiqueDate" || /(?:講評|評圖|評量)/.test(context)) return "critique";
  if (candidate.role === "classDate") return "class";
  return "other";
}

export function extractAssignmentContext(text, dates, dueTime) {
  const teacherMatch = text.match(/([\p{Script=Han}]{1,8}老師)(?=\s*(?:提醒|說|公告)\s*[:：]?)/u);
  const platformMatch = text.match(/(?:上傳|Upload)\s*(?:至|到|[:：])\s*(Moodle|Google Classroom|Microsoft Teams|Teams|課程平台)(?=\s|[，,。；;]|$)/i);
  const topicMatch = text.match(/主題\s*(?:是|為|[:：])\s*([^，,。；;\n]+)/);
  const filenameMatch = text.match(/(?:檔案?請)?(?:統一)?(?:檔名|命名)(?:格式)?\s*(?:是|為|[:：])\s*([^，,。；;\n]+)/);
  const penaltyMatch = text.match(/(逾期[^，,。；;\n]{0,36}(?:扣|減)[^，,。；;\n]{0,24}(?:%|分))/);
  const urls = [...text.matchAll(/https?:\/\/[^\s，,。；;]+/gi)].map((match, index) =>
    matchedContextEntity(text, match, `url-${index + 1}`, "url", match[0]));
  const milestones = dates.candidates.map((candidate, index) => {
    const milestoneType = milestoneTypeFor(text, candidate);
    return makeEntity({
      id: `milestone-${index + 1}`,
      value: candidate.value,
      normalizedValue: candidate.value,
      sourceText: candidate.sourceText,
      sourceTexts: candidate.sourceTexts ?? [candidate.sourceText],
      sourceStart: candidate.sourceStart,
      sourceEnd: candidate.sourceEnd,
      confidence: candidate.confidence,
      needsConfirmation: candidate.needsConfirmation,
      category: "milestone",
      date: candidate.value,
      time: milestoneType === "deadline" ? dueTime.value : "",
      milestoneType,
      dateRole: candidate.role,
    });
  });
  return {
    teacher: matchedContextEntity(text, teacherMatch, "teacher-1", "teacher"),
    platform: matchedContextEntity(text, platformMatch, "platform-1", "platform"),
    topic: matchedContextEntity(text, topicMatch, "topic-1", "topic"),
    filenameRule: matchedContextEntity(text, filenameMatch, "filename-rule-1", "filenameRule"),
    penaltyRule: matchedContextEntity(
      text,
      penaltyMatch,
      "penalty-rule-1",
      "penaltyRule",
      penaltyMatch?.[0] ?? "",
    ),
    urls,
    milestones,
  };
}
