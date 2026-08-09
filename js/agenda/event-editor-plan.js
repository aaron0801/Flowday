import { normalizeThingEntity } from "../domain/thing-contract.js";

const EDITABLE_EVENT_TYPES = Object.freeze([
  "personal-event",
  "reminder",
  "project-stage",
]);

function optionalText(value, maximum = 2_000) {
  const text = String(value ?? "").trim();
  return text ? text.slice(0, maximum) : null;
}

export function eventEditorValues(thing = null, fallbackDate = "") {
  const type = EDITABLE_EVENT_TYPES.includes(thing?.type) ? thing.type : "personal-event";
  const usesDueDate = type === "reminder";
  return Object.freeze({
    title: thing?.title ?? "",
    type,
    date: (usesDueDate ? thing?.due_date : thing?.start_date) ?? fallbackDate,
    startTime: (usesDueDate ? thing?.due_time : thing?.start_time) ?? "",
    endDate: usesDueDate ? "" : thing?.end_date ?? thing?.start_date ?? fallbackDate,
    endTime: usesDueDate ? "" : thing?.end_time ?? "",
    allDay: usesDueDate ? !thing?.due_time : thing?.all_day !== false,
    courseId: thing?.course_id ?? "",
    location: thing?.location ?? "",
    notes: thing?.notes ?? "",
    priority: thing?.priority ?? "normal",
  });
}

export function buildEventEditorPlan({
  values = {},
  existing = null,
  accountId,
  now = new Date().toISOString(),
  generateId = () => crypto.randomUUID(),
} = {}) {
  if (!accountId) throw new TypeError("目前沒有可寫入的帳號資料空間");
  const type = EDITABLE_EVENT_TYPES.includes(values.type)
    ? values.type
    : existing?.type ?? "personal-event";
  const title = optionalText(values.title, 500);
  if (!title) throw new TypeError("行程名稱不可空白");
  const date = optionalText(values.date, 10);
  if (!date) throw new TypeError("請設定日期");
  const allDay = Boolean(values.allDay);
  const startTime = allDay ? null : optionalText(values.startTime, 5);
  const id = existing?.id ?? generateId();
  const isReminder = type === "reminder";
  const endDate = isReminder
    ? null
    : optionalText(values.endDate, 10) ?? date;
  const endTime = isReminder || allDay ? null : optionalText(values.endTime, 5);
  const thing = normalizeThingEntity({
    ...existing,
    id,
    user_id: accountId,
    title,
    type,
    status: existing?.status ?? "planned",
    start_date: isReminder ? null : date,
    start_time: isReminder ? null : startTime,
    end_date: isReminder ? null : endDate,
    end_time: isReminder ? null : endTime,
    due_date: isReminder ? date : null,
    due_time: isReminder ? startTime : null,
    all_day: allDay,
    course_id: optionalText(values.courseId, 64),
    location: optionalText(values.location, 500),
    notes: optionalText(values.notes, 20_000),
    priority: values.priority ?? existing?.priority ?? "normal",
    source: existing?.source ?? "manual",
    updated_at: now,
    client_mutation_id: generateId(),
  }, {
    accountId,
    now,
    generateId: () => id,
  });
  return Object.freeze({
    status: "ready",
    targetThingId: id,
    operations: Object.freeze([Object.freeze({
      action: "upsert",
      entityType: "things",
      id,
      value: thing,
    })]),
  });
}
