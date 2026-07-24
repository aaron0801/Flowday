import {
  DELIVERY_MARKERS,
  GRADING_MARKERS,
  NOISE_PATTERNS,
  REMINDER_MARKERS,
  REQUIREMENT_MARKERS,
  TASK_MARKERS,
} from "./dictionaries.js";

function containsAny(text, words) {
  return words.some((word) => text.includes(word));
}

export function classifySegment(segment) {
  const text = segment.normalizedValue;
  let category = "unknown";
  if (NOISE_PATTERNS.some((pattern) => pattern.test(text))) category = "noise";
  else if (containsAny(text, GRADING_MARKERS)) category = "gradingCriterion";
  else if (containsAny(text, REQUIREMENT_MARKERS)) category = "requirement";
  else if (containsAny(text, DELIVERY_MARKERS)) category = "deliverable";
  else if (containsAny(text, REMINDER_MARKERS)) category = "reminder";
  else if (containsAny(text, TASK_MARKERS) || /(?:要做|請先|第一步)/.test(text)) category = "task";
  else if (/(?:截止|以前|前繳|前交)/.test(text)) category = "dueDate";
  return { ...segment, category };
}

export function classifySegments(segments) {
  return segments.map(classifySegment);
}
