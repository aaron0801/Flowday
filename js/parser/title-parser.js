import { CORE_PRODUCTS } from "./dictionaries.js";
import { makeEntity } from "./entity-normalizer.js";

function cleanCandidate(value) {
  return String(value ?? "")
    .replace(/^(?:作業名稱|題目|主題|報告名稱)\s*[:：]\s*/, "")
    .replace(/^(?:老師說|請|記得|需要)\s*/, "")
    .replace(/(?:今天|明天|後天|大後天|本週|這週|下週|下下週|星期[一二三四五六日天]|週[一二三四五六日天]).*$/g, "")
    .replace(/(?:\d{1,4}[年/-]\d{1,2}(?:[月/-]\d{1,2})?).*$/g, "")
    .replace(/(?:需繳交|繳交|包含|需附|提供|截止|請先|不超過|至少).*$/g, "")
    .replace(/[，,。；;:：]+$/g, "")
    .replace(/\s+/g, "")
    .trim();
}

function productCandidate(text, courseName = "") {
  if (courseName && new RegExp(`${courseName}期末作業`).test(text) && /完成模型|模型/.test(text)) {
    return `${courseName}期末模型`;
  }
  const firstClause = text.split(/[，,。；;\n]/)[0] ?? "";
  let candidate = firstClause
    .replace(new RegExp(`^${courseName ? `${courseName}(?:課)?` : ""}(?:要做|要|作業[:：]?|期末作業[:：]?)`), "")
    .replace(/^(?:要做|要|作業[:：]?)/, "");
  candidate = cleanCandidate(candidate);

  const product = CORE_PRODUCTS.find((word) => candidate.includes(word))
    ?? CORE_PRODUCTS.find((word) => text.includes(word));
  if (!product) return candidate;

  if (product === "簡報" && courseName === "英文" && !candidate.includes("英文")) {
    return `${candidate.replace(/簡報.*$/, "")}英文簡報`;
  }
  if (candidate.length > 2 && candidate.length <= 24) return candidate;
  const contextMatch = text.match(new RegExp(`([^，,。；;\\n]{0,12}${product})`));
  return cleanCandidate(contextMatch?.[1] ?? product);
}

export function parseCourseCandidate(text, courses = []) {
  const matches = courses.filter((course) => text.includes(course.name));
  const selected = matches.length === 1 ? matches[0] : null;
  return makeEntity({
    id: "course-candidate-1",
    value: selected?.id ?? "",
    normalizedValue: selected?.id ?? "",
    sourceText: matches.map((course) => course.name).join("、"),
    sourceStart: selected ? text.indexOf(selected.name) : -1,
    sourceEnd: selected ? text.indexOf(selected.name) + selected.name.length : -1,
    confidence: selected ? "high" : "low",
    needsConfirmation: !selected,
    category: "course",
    label: selected?.name ?? "",
    candidates: matches.map((course) => ({ id: course.id, name: course.name })),
  });
}

export function parseTitle(text, courseCandidate) {
  const explicit = text.match(/(?:作業名稱|題目|主題|報告名稱)\s*[:：]\s*([^，,。；;\n]+)/);
  const courseName = courseCandidate.label ?? "";
  let value = explicit ? cleanCandidate(explicit[1]) : productCandidate(text, courseName);
  let confidence = explicit ? "high" : "medium";
  let needsConfirmation = !explicit;
  if (!value) {
    value = "";
    confidence = "low";
    needsConfirmation = true;
  }
  if (value.length > 24) {
    value = value.slice(0, 24);
    confidence = "low";
    needsConfirmation = true;
  }
  const sourceText = explicit?.[0] ?? text.split(/[，,。；;\n]/)[0] ?? "";
  const sourceStart = sourceText ? text.indexOf(sourceText) : -1;
  return makeEntity({
    id: "title-1",
    value,
    normalizedValue: value,
    sourceText,
    sourceStart,
    sourceEnd: sourceStart >= 0 ? sourceStart + sourceText.length : -1,
    confidence,
    needsConfirmation,
    category: "title",
  });
}
