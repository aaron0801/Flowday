import { APP_METADATA } from "../metadata.js";
import { ENTITY_TYPES } from "./schema.js";
import { sha256, stableJson } from "./checksum.js";

export const BACKUP_FORMAT_VERSION = 1;

const PRIVATE_FIELDS = new Set([
  "access_token",
  "refresh_token",
  "provider_token",
  "provider_refresh_token",
  "supabase_session",
  "publishableKey",
  "password",
  "secret",
]);

function sanitize(value) {
  if (Array.isArray(value)) return value.map(sanitize);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !PRIVATE_FIELDS.has(key))
      .map(([key, item]) => [key, sanitize(item)]),
  );
}

export async function createBackup(repository, {
  exportedAt = new Date().toISOString(),
} = {}) {
  const entities = Object.fromEntries(
    ENTITY_TYPES.map((type) => [type, sanitize(repository.list(type, { includeDeleted: true }))]),
  );
  const payload = {
    formatVersion: BACKUP_FORMAT_VERSION,
    schemaVersion: 2,
    appVersion: APP_METADATA.appVersion,
    exportedAt,
    entities,
  };
  return {
    ...payload,
    checksum: await sha256(stableJson(payload)),
  };
}

export async function inspectBackup(input) {
  const backup = typeof input === "string" ? JSON.parse(input) : structuredClone(input);
  const checksum = backup.checksum;
  const payload = { ...backup };
  delete payload.checksum;
  const calculated = await sha256(stableJson(payload));
  const incompatibleFields = Object.keys(backup.entities ?? {})
    .filter((key) => !ENTITY_TYPES.includes(key));
  return {
    valid: checksum === calculated
      && backup.formatVersion === BACKUP_FORMAT_VERSION
      && backup.schemaVersion <= 2,
    checksum,
    calculatedChecksum: calculated,
    incompatibleFields,
    summary: {
      version: backup.appVersion,
      exportedAt: backup.exportedAt,
      courses: backup.entities?.courses?.length ?? 0,
      assignments: backup.entities?.assignments?.length ?? 0,
      assignmentBlocks: backup.entities?.assignment_blocks?.length ?? 0,
    },
    backup,
  };
}

export async function importBackup(repository, inspection, {
  mode = "merge",
} = {}) {
  if (!inspection?.valid) throw new Error("Backup checksum or schema is invalid");
  if (!["merge", "replace"].includes(mode)) throw new TypeError("Unknown backup import mode");
  await repository.local.putMetadata("lastKnownGood", {
    createdAt: new Date().toISOString(),
    reason: "before-backup-import",
    snapshot: repository.snapshot(),
  });
  const mutations = [];
  for (const entityType of ENTITY_TYPES) {
    const rows = inspection.backup.entities?.[entityType] ?? [];
    const incomingIds = new Set(rows.map((row) => row.id));
    if (mode === "replace") {
      repository.list(entityType).forEach((existing) => {
        if (!incomingIds.has(existing.id)) {
          mutations.push({
            entityType,
            entity: existing,
            operation: "delete",
            baseRevision: existing.revision,
          });
        }
      });
    }
    for (const row of rows) {
      const existing = repository.get(entityType, row.id, { includeDeleted: true });
      if (mode === "merge" && existing && Number(existing.revision) > Number(row.revision)) {
        continue;
      }
      mutations.push({
        entityType,
        entity: { ...row, user_id: repository.accountId },
        operation: row.deleted_at ? "delete" : "upsert",
        baseRevision: existing?.revision ?? 0,
      });
    }
  }
  if (mutations.length) await repository.mutateBatch(mutations);
  return {
    ok: true,
    importedCount: mutations.length,
    restorePointAvailable: true,
  };
}

export async function restoreBeforeImport(repository) {
  const point = await repository.local.getMetadata("lastKnownGood");
  if (!point?.snapshot) throw new Error("找不到匯入前復原點");
  return repository.restoreSnapshot(point.snapshot, { reason: "rollback-backup-import" });
}
