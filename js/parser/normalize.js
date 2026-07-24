import { MAX_SOURCE_LENGTH } from "./parser-version.js";

const BULLET_PATTERN = /^[\t ]*(?:[-—–・•●▪◦*＊]|(?:\d+|[一二三四五六七八九十]+)[.、]|[（(]\d+[）)])[\t ]*/;

function normalizeLine(line) {
  return line
    .replace(/\t/g, " ")
    .replace(/[ ]{2,}/g, " ")
    .replace(BULLET_PATTERN, "• ")
    .trimEnd();
}

export function normalizeInput(source) {
  const rawText = String(source ?? "");
  const truncated = rawText.length > MAX_SOURCE_LENGTH;
  const limited = rawText.slice(0, MAX_SOURCE_LENGTH);
  const text = limited
    .replace(/\r\n?/g, "\n")
    .normalize("NFKC")
    .replace(/[﹐､]/g, "、")
    .replace(/[；﹔]/g, "；")
    .replace(/[：﹕]/g, "：")
    .replace(/[。]{2,}/g, "。")
    .split("\n")
    .map(normalizeLine)
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return {
    rawText,
    text,
    truncated,
    sourceType: /\n|^[•\-—]/m.test(text) ? "multiline" : "plain-text",
  };
}
