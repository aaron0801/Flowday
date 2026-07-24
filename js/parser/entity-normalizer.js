import { ACTION_SYNONYMS, VALUE_SYNONYMS } from "./dictionaries.js";

const trimValue = (value) => String(value ?? "")
  .replace(/^[\s,，、;；:：。]+|[\s,，、;；:：。]+$/g, "")
  .replace(/\s+/g, " ")
  .trim();

export function normalizeValue(value) {
  const cleaned = trimValue(value);
  const direct = VALUE_SYNONYMS.get(cleaned.toLocaleLowerCase("zh-Hant"))
    ?? VALUE_SYNONYMS.get(cleaned);
  return direct ?? cleaned;
}

export function normalizeTaskValue(value) {
  let normalized = trimValue(value)
    .replace(/^(?:請|記得|需要|要|先|優先|首先|第一步)+/, "")
    .trim();

  if (/^流程圖$/.test(normalized)) return "製作流程圖";
  if (/^(?:英文)?口說稿$/.test(normalized)) return `撰寫${normalized}`;
  if (/^發音練習$/.test(normalized)) return "練習英文發音";
  if (/^情境圖排版$/.test(normalized)) return "完成情境圖排版";
  if (/^設計理念$/.test(normalized)) return "撰寫設計理念";
  if (/^模型$/.test(normalized)) return "完成模型";
  if (/^簡報$/.test(normalized)) return "製作簡報";
  if (/^講稿$/.test(normalized)) return "撰寫講稿";
  if (!/^(?:製作|完成|拍攝|撰寫|整理|準備|購買|列印|上傳|練習|查找|蒐集)/.test(normalized)) {
    for (const [pattern, replacement] of ACTION_SYNONYMS) {
      if (!pattern.test(normalized)) continue;
      normalized = normalized.replace(pattern, replacement);
      break;
    }
  }
  if (/^[^，、]{1,12}排版$/.test(normalized) && !/^完成/.test(normalized)) {
    return `完成${normalized}`;
  }
  return normalizeValue(normalized);
}

export function makeEntity({
  id,
  value = "",
  normalizedValue = "",
  sourceText = "",
  sourceStart = -1,
  sourceEnd = -1,
  confidence = "low",
  needsConfirmation = true,
  category = "unknown",
  ...extra
}) {
  const normalized = normalizedValue || normalizeValue(value);
  return {
    id,
    value: String(value ?? ""),
    normalizedValue: normalized,
    sourceText: String(sourceText ?? ""),
    sourceStart,
    sourceEnd,
    confidence,
    needsConfirmation,
    category,
    ...extra,
  };
}
