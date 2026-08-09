import { flowdayRuntime, hydrateLegacyStateFromRuntime } from "../platform/runtime.js";

export const TRASH_TYPE_LABELS = Object.freeze({
  courses: "課程",
  assignments: "作業",
  assignment_blocks: "作業項目",
  semesters: "學期",
  things: "項目",
  assignment_details: "作業設定",
  exam_details: "考試設定",
  project_details: "專案設定",
  item_blocks: "作業／專案項目",
  thing_reminders: "提醒",
  course_schedule_rules: "課表規則",
  course_occurrence_exceptions: "課程異動",
  inbox_items: "收件匣內容",
  item_links: "連結",
  item_attachments: "附件",
  tags: "標籤",
  thing_tags: "標籤關聯",
});

const STRUCTURAL_ENTITY_TYPES = new Set([
  "assignment_details",
  "exam_details",
  "project_details",
  "thing_tags",
]);

function runtime() {
  const current = flowdayRuntime();
  if (!current?.repository || !current?.local) {
    throw new Error("Flowday 本機資料層尚未啟動");
  }
  return current;
}

export async function listTrash() {
  const rows = await runtime().local.listTrash();
  const deletedKeys = new Set(rows.map((item) => `${item.entityType}:${item.entityId}`));
  return rows.map((item) => {
    const value = item.value ?? {};
    const parentThingId = value.thing_id ?? value.assignment_id ?? "";
    const thingType = item.entityType === "things" ? value.type : "";
    const thingLabel = {
      assignment: "作業",
      exam: "考試",
      "course-session": "課程",
      "school-event": "校務事件",
      reminder: "提醒",
      "personal-event": "個人行程",
      "project-stage": "專案階段",
      draft: "草稿",
      "inbox-item": "收件匣內容",
    }[thingType];
    return {
      ...item,
      title: value.title || value.name || value.content || value.label || "未命名項目",
      typeLabel: thingLabel ?? TRASH_TYPE_LABELS[item.entityType] ?? "資料",
      hiddenByParent: Boolean(parentThingId && deletedKeys.has(`things:${parentThingId}`)),
      structural: STRUCTURAL_ENTITY_TYPES.has(item.entityType),
    };
  });
}

function deletedChildren(current, entityType, entityId) {
  const deleted = (type) => current.repository.list(type, { includeDeleted: true })
    .filter((row) => row.deleted_at);
  if (entityType === "assignments") {
    return deleted("assignment_blocks")
      .filter((row) => row.assignment_id === entityId)
      .map((row) => ({ entityType: "assignment_blocks", entityId: row.id }));
  }
  if (entityType === "things") {
    return [
      ...["assignment_details", "exam_details", "project_details"]
        .flatMap((type) => deleted(type)
          .filter((row) => row.thing_id === entityId)
          .map((row) => ({ entityType: type, entityId: row.id }))),
      ...["item_blocks", "thing_reminders", "inbox_items", "item_links", "item_attachments", "thing_tags"]
        .flatMap((type) => deleted(type)
          .filter((row) => row.thing_id === entityId)
          .map((row) => ({ entityType: type, entityId: row.id }))),
    ];
  }
  if (entityType === "courses") {
    const rules = deleted("course_schedule_rules")
      .filter((row) => row.course_id === entityId);
    const ruleIds = new Set(rules.map((row) => row.id));
    return [
      ...rules.map((row) => ({ entityType: "course_schedule_rules", entityId: row.id })),
      ...deleted("course_occurrence_exceptions")
        .filter((row) => ruleIds.has(row.schedule_rule_id))
        .map((row) => ({ entityType: "course_occurrence_exceptions", entityId: row.id })),
    ];
  }
  if (entityType === "course_schedule_rules") {
    return deleted("course_occurrence_exceptions")
      .filter((row) => row.schedule_rule_id === entityId)
      .map((row) => ({ entityType: "course_occurrence_exceptions", entityId: row.id }));
  }
  return [];
}

export async function restoreTrashItem(entityType, entityId) {
  const current = runtime();
  const restored = await current.repository.restore(entityType, entityId);
  if (!restored) return false;
  const children = deletedChildren(current, entityType, entityId);
  for (const child of children) {
    await current.repository.restore(child.entityType, child.entityId);
  }
  await hydrateLegacyStateFromRuntime();
  return true;
}

async function permanentlyDeleteOne(current, entityType, entityId) {
  if (current.sync) {
    const { error } = await current.auth.client.rpc("purge_deleted_entity", {
      entity_type: entityType,
      entity_id: entityId,
    });
    if (error) throw error;
  }
  await current.repository.permanentlyDelete(entityType, entityId);
}

export async function permanentlyDeleteTrashItem(entityType, entityId) {
  const current = runtime();
  if (current.sync && globalThis.navigator?.onLine === false) {
    throw new Error("離線時不可永久刪除，避免雲端資料之後重新出現");
  }
  const children = deletedChildren(current, entityType, entityId);
  for (const child of [...children].reverse()) {
    await permanentlyDeleteOne(current, child.entityType, child.entityId);
  }
  await permanentlyDeleteOne(current, entityType, entityId);
  return true;
}

export async function emptyTrash() {
  const items = await listTrash();
  for (const item of items) {
    await permanentlyDeleteTrashItem(item.entityType, item.entityId);
  }
  return items.length;
}
