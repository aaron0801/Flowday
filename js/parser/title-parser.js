import { CORE_PRODUCTS } from "./dictionaries.js";
import { makeEntity } from "./entity-normalizer.js";

const DATE_LEAD_SOURCE = String.raw`(?:今天|明天|後天|大後天|(?:本週|這週|下週|下下週)(?:星期)?[一二三四五六日天]?|月底(?:前|以前)?|(?:星期|週)[一二三四五六日天]|\d{1,4}\s*[年/-]\s*\d{1,2}(?:\s*[月/-]\s*\d{1,2})?)`;

function escapePattern(value) {
  return String(value ?? "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function displayCourseLabel(value) {
  return String(value ?? "")
    .trim()
    .replace(/\(([一二三四五六七八九十]+)\)/g, "（$1）");
}

function semanticText(value) {
  return String(value ?? "")
    .replace(/<(?:script|style)\b[^>]*>[\s\S]*?<\/(?:script|style)\s*>/gi, " ")
    .replace(/<[^>\n]*>/g, " ");
}

function cleanCandidate(value) {
  return semanticText(value)
    .replace(/^[^\p{L}\p{N}【]+/u, "")
    .replace(/^(?:作業名稱|題目|主題|報告名稱)\s*[:：]\s*/, "")
    .replace(/^(?:各位同學好|同學們好|大家好)[，,:：\s]*/, "")
    .replace(/^(?:[^，,:：\s]{1,10}老師)?(?:說|提醒|公告)?\s*[:：]?\s*/, "")
    .replace(/^(?:請|記得|需要)\s*/, "")
    .replace(/(?:今天|明天|後天|大後天|本週|這週|下週|下下週|星期[一二三四五六日天]|週[一二三四五六日天]).*$/g, "")
    .replace(/(?:\d{1,4}\s*[年/-]\s*\d{1,2}(?:\s*[月/-]\s*\d{1,2})?).*$/g, "")
    .replace(/(?:需繳交|繳交|包含|需附|提供|截止|請先|不超過|至少).*$/g, "")
    .replace(/\s*(?:請於|請在|需於|要在|Due\b\s*:?).*$/i, "")
    .replace(/\s*(?:更新|延期|延後|更正|取消)\s*$/g, "")
    .replace(/[|｜]+/g, " ")
    .replace(/^【[^】]+】\s*/, "")
    .replace(/[，,。；;:：]+$/g, "")
    .replace(/\s*(?:更新|延期|延後|更正|取消)\s*$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function productCandidate(text, courseName = "") {
  if (courseName && new RegExp(`${escapePattern(courseName)}期末作業`).test(text) && /完成模型|模型/.test(text)) {
    return `${courseName}期末模型`;
  }
  const firstClause = text.split(/[，,。；;\n]/)[0] ?? "";
  const submittedTitle = firstClause.match(
    new RegExp(`^${DATE_LEAD_SOURCE}.{0,12}?(?:繳交|上傳|交)\\s*(.+)$`),
  );
  if (submittedTitle?.[1]) return cleanCandidate(submittedTitle[1]);
  if (/^(?:請)?(?:於|在)\s*(?:今天|明天|後天|本週|下週|\d{1,4}[\d\s年月\/-]*)/.test(firstClause)
    && /(?:前交|繳交|上傳|截止)/.test(firstClause)) {
    return "";
  }
  let candidate = firstClause
    .replace(new RegExp(`^${DATE_LEAD_SOURCE}\\s*`), "")
    .replace(new RegExp(`^${courseName ? `${escapePattern(courseName)}(?:課)?` : ""}(?:要做|要|作業[:：]?|期末作業[:：]?)`), "")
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
  const inferredMatch = selected
    ? null
    : text.match(/^【([^】\n]{2,32})】/)
      ?? text.match(/([\p{L}\p{N}][\p{L}\p{N} &_-]{1,24}?課)(?=的)/u)
      ?? text.match(/課程(?:是|為|[:：])\s*([^，,。；;\n]{2,32})/u);
  const inferredSource = inferredMatch?.[1]?.trim() ?? "";
  const inferredLabel = displayCourseLabel(inferredSource);
  const inferredStart = inferredSource ? text.indexOf(inferredSource) : -1;
  return makeEntity({
    id: "course-candidate-1",
    value: selected?.id ?? "",
    normalizedValue: selected?.id ?? "",
    sourceText: selected?.name ?? inferredLabel,
    sourceStart: selected ? text.indexOf(selected.name) : inferredStart,
    sourceEnd: selected
      ? text.indexOf(selected.name) + selected.name.length
      : inferredStart >= 0 ? inferredStart + inferredSource.length : -1,
    confidence: selected ? "high" : inferredLabel ? "medium" : "low",
    needsConfirmation: !selected,
    category: "course",
    label: selected?.name ?? inferredLabel,
    candidates: selected
      ? matches.map((course) => ({ id: course.id, name: course.name }))
      : inferredLabel ? [{ id: "", name: inferredLabel, inferred: true }] : [],
    inferred: Boolean(inferredLabel),
  });
}

export function parseTitle(text, courseCandidate) {
  const explicit = text.match(/(?:作業名稱|作業|題目|主題|報告名稱)\s*(?:是|為|[:：])\s*([^，,。；;\n]+)/);
  const bracketTitle = text.match(/^【[^】]+】\s*([^\n，,。；;]+)/);
  const courseOwnedTitle = text.match(/(?:課|課程)的\s*([^，,。；;\n]{1,36}?(?:作業|報告|專題|簡報|模型|提案|海報|展板|心得|作品|口說|影片|錄音))/);
  const dateLedSubmission = text.match(
    new RegExp(`^${DATE_LEAD_SOURCE}.{0,12}?(?:繳交|上傳|交)\\s*([^，,。；;\\n]+)`),
  );
  const dateLedExam = text.match(
    new RegExp(`^${DATE_LEAD_SOURCE}\\s*([^，,。；;\\n]{1,36}?(?:期中考|期末考|小考|考試|測驗))`),
  );
  const announcedTitle = text.match(/(?:^|[，,:：])\s*((?:期中|期末)?[^，,。；;\n]{1,30}?(?:作業|報告|專題|簡報|模型|提案|海報|展板|心得|作品|口說|影片|錄音|小考|考試|測驗))(?=\s*(?:請於|請在|需於|要在|截止|Due\s*:|[，,。；;\n]|$))/i);
  const courseName = courseCandidate.label ?? "";
  const preferProductCandidate = Boolean(
    !explicit
    && courseName
    && (
      new RegExp(`^${escapePattern(courseName)}(?:課)?(?:要做|要)`).test(text)
      || (new RegExp(`${escapePattern(courseName)}期末作業`).test(text) && /完成模型|模型/.test(text))
    ),
  );
  const structured = explicit
    ?? bracketTitle
    ?? courseOwnedTitle
    ?? dateLedSubmission
    ?? dateLedExam
    ?? (preferProductCandidate ? null : announcedTitle);
  let value = structured ? cleanCandidate(structured[1]) : productCandidate(text, courseName);
  if (courseName && value.startsWith(`${courseName}的`)) value = value.slice(courseName.length + 1).trim();
  let confidence = structured ? "high" : "medium";
  let needsConfirmation = !structured;
  if (/^(?:作業|公告|通知|更新|補充)$/.test(value)) {
    value = courseName ? `${courseName}作業` : "";
    confidence = "low";
    needsConfirmation = true;
  }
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
  const sourceText = structured?.[0] ?? text.split(/[，,。；;\n]/)[0] ?? "";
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
