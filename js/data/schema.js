export const LOCAL_DB_SCHEMA_VERSION = 3;
export const CLOUD_DB_SCHEMA_VERSION = 2;

export const LEGACY_ENTITY_TYPES = Object.freeze([
  "profiles",
  "devices",
  "courses",
  "assignments",
  "assignment_blocks",
  "user_preferences",
  "school_event_states",
  "notification_rules",
  "notification_inbox",
]);

export const UNIFIED_ENTITY_TYPES = Object.freeze([
  "semesters",
  "things",
  "assignment_details",
  "exam_details",
  "project_details",
  "item_blocks",
  "thing_reminders",
  "course_schedule_rules",
  "course_occurrence_exceptions",
  "inbox_items",
  "item_links",
  "item_attachments",
  "tags",
  "thing_tags",
]);

export const ENTITY_TYPES = Object.freeze([
  ...LEGACY_ENTITY_TYPES,
  ...UNIFIED_ENTITY_TYPES,
]);

export function entityTypesForCloudSchema(version = CLOUD_DB_SCHEMA_VERSION) {
  return Number(version) >= 2 ? ENTITY_TYPES : LEGACY_ENTITY_TYPES;
}

export const ASSIGNMENT_BLOCK_TYPES = Object.freeze([
  "task",
  "deliverable",
  "requirement",
  "grading-criterion",
  "note",
  "reminder",
  "unknown",
]);

export const LOCAL_STORES = Object.freeze({
  accounts: "accounts",
  entities: "entities",
  metadata: "metadata",
  outbox: "outbox",
  conflicts: "conflicts",
  snapshots: "snapshots",
  migrationJournal: "migration_journal",
  trash: "trash",
  drafts: "drafts",
});

export function accountEntityKey(accountId, entityType, entityId) {
  if (!accountId || !entityType || !entityId) {
    throw new TypeError("accountId, entityType and entityId are required");
  }
  return `${accountId}|${entityType}|${entityId}`;
}

export function accountScopedKey(accountId, id) {
  if (!accountId || !id) throw new TypeError("accountId and id are required");
  return `${accountId}|${id}`;
}

export function isKnownEntityType(entityType) {
  return ENTITY_TYPES.includes(entityType);
}

export function normalizePrivateEntity(entity, {
  accountId,
  entityType,
  now = new Date().toISOString(),
} = {}) {
  if (!isKnownEntityType(entityType)) throw new TypeError(`Unknown entity type: ${entityType}`);
  const id = String(entity?.id ?? "").trim();
  if (!id) throw new TypeError("Entity id is required");
  const userId = String(entity?.user_id ?? accountId ?? "").trim();
  if (!userId || userId !== accountId) {
    throw new TypeError("Entity user_id must match the active account");
  }
  return {
    ...structuredClone(entity),
    id,
    user_id: userId,
    created_at: entity.created_at || now,
    updated_at: entity.updated_at || now,
    revision: Math.max(0, Number(entity.revision) || 0),
    deleted_at: entity.deleted_at || null,
    client_mutation_id: entity.client_mutation_id || crypto.randomUUID(),
    last_modified_device_id: entity.last_modified_device_id || null,
    _entityType: entityType,
    _accountId: accountId,
    _key: accountEntityKey(accountId, entityType, id),
  };
}
