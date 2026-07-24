import { makeEntity } from "./entity-normalizer.js";

const HARD_BOUNDARY = /[\n。；;！？!?]+/g;

export function splitIntoSegments(normalized) {
  const segments = [];
  let cursor = 0;
  let sequence = 0;
  for (const match of normalized.text.matchAll(HARD_BOUNDARY)) {
    const sourceText = normalized.text.slice(cursor, match.index).trim();
    if (sourceText) {
      const sourceStart = normalized.text.indexOf(sourceText, cursor);
      segments.push(makeEntity({
        id: `segment-${++sequence}`,
        value: sourceText,
        normalizedValue: sourceText,
        sourceText,
        sourceStart,
        sourceEnd: sourceStart + sourceText.length,
        confidence: "high",
        needsConfirmation: false,
        category: "unknown",
      }));
    }
    cursor = match.index + match[0].length;
  }
  const tail = normalized.text.slice(cursor).trim();
  if (tail) {
    const sourceStart = normalized.text.indexOf(tail, cursor);
    segments.push(makeEntity({
      id: `segment-${++sequence}`,
      value: tail,
      normalizedValue: tail,
      sourceText: tail,
      sourceStart,
      sourceEnd: sourceStart + tail.length,
      confidence: "high",
      needsConfirmation: false,
      category: "unknown",
    }));
  }
  return segments;
}

function deadlineClause(value) {
  return /(?:今天|明天|後天|大後天|本週|這週|下週|下下週|月底|\d{1,4}[年/-]\d{1,2}|星期|週[一二三四五六日天]).{0,16}(?:交|繳|上傳|截止|完成)/.test(value)
    || /(?:交|繳|上傳|截止).{0,12}(?:今天|明天|後天|本週|下週|月底|\d{1,4}[年/-]\d{1,2})/.test(value);
}

export function detectMultipleAssignments(normalized) {
  const clauses = normalized.text
    .split(/[\n。；;]/)
    .flatMap((part) => part.split(/[，,](?=(?:本週|這週|下週|下下週|月底|明天|後天|\d{1,4}[/-]\d{1,2}).{0,14}(?:交|繳|上傳))/))
    .map((value) => value.trim())
    .filter(Boolean);
  const candidates = clauses.filter(deadlineClause);
  if (candidates.length < 2) {
    return { multiple: false, groups: [normalized.text], confidence: "high" };
  }
  return {
    multiple: true,
    groups: candidates,
    confidence: candidates.length >= 3 ? "high" : "medium",
  };
}
