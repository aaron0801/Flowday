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
    return expandEnumerations(value).map((item, index) => ({
      value: item,
      sourceText: item,
      ordered: index === 0,
      inferred: !includesAny(item, TASK_MARKERS),
    }));
  }

  const include = text.match(/包含\s*(.+)$/);
  if (include && !includesAny(text.slice(0, include.index), ["繳交", "交件", "需附", "提供"])) {
    return expandEnumerations(include[1]).map((item) => ({
      value: item,
      sourceText: item,
      ordered: false,
      inferred: !includesAny(item, TASK_MARKERS),
    }));
  }

  const actionPattern = /(?:製作|完成|拍攝|撰寫|整理|準備|購買|列印|練習|查找|蒐集|上傳)[^，,。；;\n]*/g;
  for (const match of text.matchAll(actionPattern)) {
    const value = match[0]
      .replace(/(?:並)?(?:於|在)?\s*(?:今天|明天|後天|本週|下週|\d{1,4}[年/-]\d{1,2}).*$/g, "")
      .replace(/(?:需繳交|繳交|需附|提供).*$/g, "")
      .trim();
    if (!value || /^(?:上傳|繳交).*(?:PDF|檔|照片|模型|報告|簡報)$/.test(value)) continue;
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
  if (isNegatedInstruction(text)) return [];
  const markerPattern = new RegExp(`(?:${DELIVERY_MARKERS.join("|")})\\s*([^。；;\\n]+)`, "g");
  const values = [];
  for (const match of text.matchAll(markerPattern)) {
    const content = match[1]
      .replace(/(?:截止|請先|不得|不超過|至少|格式|尺寸|檔名|比例).*$/g, "")
      .trim();
    for (const item of expandEnumerations(content)) {
      const value = item
        .replace(/^(?:需|要|請)?(?:附上|提供|包含|上傳|繳交)\s*/, "")
        .replace(/(?:以前|之前|前)$/g, "")
        .trim();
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
    const clauses = segment.normalizedValue.split(/[，,](?=[^，,]*(?:不得|不可|不超過|至少|必須|格式|尺寸|字數|檔名|比例|需包含|需使用))/);
    for (const clause of clauses) {
      if (!includesAny(clause, REQUIREMENT_MARKERS)) continue;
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
    if (includesAny(value, REMINDER_MARKERS)) {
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
      || /(?:作業|題目|主題|報告|模型|簡報|提案|海報|展板|心得|作品|口說|影片)/.test(value);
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
