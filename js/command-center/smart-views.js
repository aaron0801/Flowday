import { localDateKey, parseLocalDate } from "../utils/date.js";
import { buildGlobalSearchIndex, canonicalSearchText } from "./search-index.js";

const TERMINAL_STATUSES = new Set(["completed", "cancelled", "archived"]);
const VIEW_IDS = new Set([
  "inbox",
  "now",
  "today",
  "tomorrow",
  "three-days",
  "this-week",
  "next-week",
  "waiting",
  "undated",
  "overdue",
  "completed",
  "recent-created",
  "recent-updated",
  "physical-delivery",
]);

export const DEFAULT_SMART_VIEWS = Object.freeze([
  { id: "inbox", label: "收件匣", description: "尚待整理的內容" },
  { id: "now", label: "現在要做", description: "已開始、排入今天或最急迫的事項" },
  { id: "today", label: "今天", description: "今天開始或截止" },
  { id: "tomorrow", label: "明天", description: "明天開始或截止" },
  { id: "three-days", label: "三天內", description: "今天起三天內" },
  { id: "this-week", label: "本週", description: "本週一至週日" },
  { id: "next-week", label: "下週", description: "下一個週一至週日" },
  { id: "waiting", label: "等待中", description: "等待他人或外部條件" },
  { id: "undated", label: "沒有日期", description: "尚未安排日期" },
  { id: "overdue", label: "逾期", description: "已過日期且尚未完成" },
  { id: "completed", label: "已完成", description: "已完成的內容" },
  { id: "recent-created", label: "最近新增", description: "依建立時間由新到舊" },
  { id: "recent-updated", label: "最近修改", description: "依修改時間由新到舊" },
  { id: "physical-delivery", label: "需要實體交付", description: "模型、紙本或現場交付" },
].map((view) => Object.freeze(view)));

function atNoon(value) {
  const date = value instanceof Date ? new Date(value.getTime()) : parseLocalDate(value);
  date.setHours(12, 0, 0, 0);
  return date;
}

function offsetDate(reference, offset) {
  const date = atNoon(reference);
  date.setDate(date.getDate() + offset);
  return localDateKey(date);
}

function week(reference, next = false) {
  const date = atNoon(reference);
  const mondayOffset = -((date.getDay() + 6) % 7) + (next ? 7 : 0);
  return {
    start: offsetDate(date, mondayOffset),
    end: offsetDate(date, mondayOffset + 6),
  };
}

function active(document) {
  return !TERMINAL_STATUSES.has(document.status);
}

function activityDocument(document) {
  return document.type !== "course" && !["draft", "inbox-item"].includes(document.type);
}

function dateMatches(document, start, end = start) {
  return Boolean(
    document.date
    && document.date <= end
    && (document.endDate || document.date) >= start,
  );
}

function defaultPredicate(viewId, document, reference) {
  const today = localDateKey(reference);
  if (viewId === "inbox") {
    return ["draft", "inbox-item"].includes(document.type) || document.status === "inbox";
  }
  if (!activityDocument(document)) return false;
  if (viewId === "now") {
    return active(document) && (
      document.scheduledDates.includes(today)
      || document.status === "in-progress"
      || (document.date && document.date <= today)
    );
  }
  if (viewId === "today") return active(document) && dateMatches(document, today);
  if (viewId === "tomorrow") return active(document) && dateMatches(document, offsetDate(reference, 1));
  if (viewId === "three-days") {
    return active(document) && dateMatches(document, today, offsetDate(reference, 2));
  }
  if (viewId === "this-week") {
    const range = week(reference);
    return active(document) && dateMatches(document, range.start, range.end);
  }
  if (viewId === "next-week") {
    const range = week(reference, true);
    return active(document) && dateMatches(document, range.start, range.end);
  }
  if (viewId === "waiting") return document.status === "waiting";
  if (viewId === "undated") return active(document) && !document.date;
  if (viewId === "overdue") {
    return active(document) && Boolean(
      (document.endDate || document.date)
      && (document.endDate || document.date) < today,
    );
  }
  if (viewId === "completed") return document.status === "completed";
  if (viewId === "physical-delivery") return active(document) && document.flags.physicalDelivery;
  return true;
}

function dateSort(left, right) {
  return (left.date || "9999-12-31").localeCompare(right.date || "9999-12-31")
    || left.title.localeCompare(right.title, "zh-Hant")
    || left.id.localeCompare(right.id);
}

function sortView(viewId, items) {
  if (viewId === "recent-created") {
    return items.sort((left, right) =>
      right.createdAt.localeCompare(left.createdAt) || dateSort(left, right));
  }
  if (viewId === "recent-updated") {
    return items.sort((left, right) =>
      right.updatedAt.localeCompare(left.updatedAt) || dateSort(left, right));
  }
  return items.sort(dateSort);
}

function normalizeConditionList(value, maximum = 20) {
  return Array.isArray(value)
    ? [...new Set(value.map((item) => String(item ?? "").trim()).filter(Boolean))].slice(0, maximum)
    : [];
}

export function normalizeSmartViewConditions(value = {}) {
  return Object.freeze({
    query: String(value.query ?? "").trim().slice(0, 120),
    types: Object.freeze(normalizeConditionList(value.types)),
    statuses: Object.freeze(normalizeConditionList(value.statuses)),
    dateView: VIEW_IDS.has(value.dateView) ? value.dateView : "",
    courseId: String(value.courseId ?? "").trim().slice(0, 80),
    missingStartDate: value.missingStartDate === true,
    incompleteDeliverables: value.incompleteDeliverables === true,
    physicalDelivery: value.physicalDelivery === true,
  });
}

export function smartViewConditionsFromCommandQuery(query = {}) {
  const dateViews = Object.freeze({
    今天: "today",
    明天: "tomorrow",
    三天內: "three-days",
    本週: "this-week",
    下週: "next-week",
    無日期: "undated",
    逾期: "overdue",
  });
  const dateLabel = (query.appliedLabels ?? []).find((label) => dateViews[label]);
  const original = canonicalSearchText(query.query);
  const missingStartDate = /(?:尚未安排|沒有|未設定)(?:開始日|開始日期)/.test(original);
  const incompleteDeliverables = /(?:仍有|還有|有)?(?:交付項目|交付物|交付清單)(?:尚未|未)(?:完成|準備)/.test(original);
  const requiresPhysicalDelivery = /(?:需要|必須|要)?(?:實體|紙本)(?:交付|繳交|送件)/.test(original);
  const originalFileQuery = /(?:上傳|繳交|提交).*原始檔/.test(original);
  return normalizeSmartViewConditions({
    query: originalFileQuery
      ? "原始檔"
      : missingStartDate || incompleteDeliverables || requiresPhysicalDelivery
        ? ""
        : query.text ?? "",
    types: query.type ? [query.type] : [],
    dateView: dateLabel ? dateViews[dateLabel] : "",
    missingStartDate,
    incompleteDeliverables,
    physicalDelivery: requiresPhysicalDelivery,
  });
}

export function normalizeSavedSmartViews(value = []) {
  if (!Array.isArray(value)) return Object.freeze([]);
  const seen = new Set();
  const result = [];
  for (const input of value) {
    const id = String(input?.id ?? "").trim().slice(0, 80);
    const label = String(input?.label ?? "").trim().replace(/\s+/g, " ").slice(0, 30);
    if (!id || !label || seen.has(id)) continue;
    seen.add(id);
    result.push(Object.freeze({
      id,
      label,
      conditions: normalizeSmartViewConditions(input.conditions),
      createdAt: String(input.createdAt ?? ""),
      updatedAt: String(input.updatedAt ?? input.createdAt ?? ""),
    }));
    if (result.length >= 30) break;
  }
  return Object.freeze(result);
}

export function createSavedSmartView({
  label,
  conditions,
} = {}, existing = [], {
  generateId = () => crypto.randomUUID(),
  now = new Date().toISOString(),
} = {}) {
  const normalizedLabel = String(label ?? "").trim().replace(/\s+/g, " ").slice(0, 30);
  if (!normalizedLabel) throw new TypeError("智慧視圖名稱不可空白");
  const views = normalizeSavedSmartViews(existing);
  if (views.some((view) => view.label.toLocaleLowerCase("zh-Hant") === normalizedLabel.toLocaleLowerCase("zh-Hant"))) {
    throw new TypeError("已經有同名的智慧視圖");
  }
  return Object.freeze({
    id: String(generateId()),
    label: normalizedLabel,
    conditions: normalizeSmartViewConditions(conditions),
    createdAt: now,
    updatedAt: now,
  });
}

export function removeSavedSmartView(views, viewId) {
  return normalizeSavedSmartViews(views).filter((view) => view.id !== viewId);
}

function customViewMatches(document, conditions, reference) {
  if (conditions.types.length) {
    const typeMatch = conditions.types.includes(document.type)
      || (conditions.types.includes("course-session") && document.type === "course");
    if (!typeMatch) return false;
  }
  if (conditions.statuses.length && !conditions.statuses.includes(document.status)) return false;
  if (conditions.courseId && document.courseId !== conditions.courseId) return false;
  if (conditions.missingStartDate && !document.flags.missingStartDate) return false;
  if (conditions.incompleteDeliverables && !document.flags.incompleteDeliverable) return false;
  if (conditions.physicalDelivery && !document.flags.physicalDelivery) return false;
  if (conditions.dateView && !defaultPredicate(conditions.dateView, document, reference)) return false;
  if (conditions.query) {
    const query = canonicalSearchText(conditions.query);
    const terms = query.split(" ").filter(Boolean);
    if (!document.searchableText.includes(query)
      && !(terms.length > 1 && terms.every((term) => document.searchableText.includes(term)))) {
      return false;
    }
  }
  return true;
}

export function selectSmartViewResults(snapshot, viewInput, {
  schoolEvents = [],
  agendaItems = [],
  reference = new Date(),
  limit = 100,
} = {}) {
  const defaultView = typeof viewInput === "string"
    ? DEFAULT_SMART_VIEWS.find((view) => view.id === viewInput)
    : DEFAULT_SMART_VIEWS.find((view) => view.id === viewInput?.id);
  const customView = defaultView ? null : viewInput;
  if (!defaultView && !customView) throw new TypeError("找不到智慧視圖");
  const documents = buildGlobalSearchIndex(snapshot, { schoolEvents, agendaItems });
  const conditions = customView ? normalizeSmartViewConditions(customView.conditions) : null;
  const filtered = documents.filter((document) => defaultView
    ? defaultPredicate(defaultView.id, document, reference)
    : customViewMatches(document, conditions, reference));
  const items = sortView(defaultView?.id ?? "custom", filtered);
  const label = defaultView?.label ?? String(customView.label ?? "自訂視圖");
  return Object.freeze({
    query: Object.freeze({
      query: label,
      text: "",
      type: "",
      dateRange: null,
      appliedLabels: Object.freeze([label]),
    }),
    smartView: defaultView ?? customView,
    items: Object.freeze(items.slice(0, Math.max(0, Number(limit) || 0))),
    total: items.length,
    emptyReason: items.length ? "" : `「${label}」目前沒有內容`,
  });
}
