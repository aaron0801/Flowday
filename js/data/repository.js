import { ENTITY_TYPES } from "./schema.js";
import { semanticallyEqualEntities } from "../sync/entity-comparison.js";

export class FlowdayRepository {
  constructor(localDatabase, {
    accountId,
    syncEngine = null,
  } = {}) {
    if (!localDatabase) throw new TypeError("Local database is required");
    if (!accountId) throw new TypeError("Account id is required");
    this.local = localDatabase;
    this.accountId = accountId;
    this.syncEngine = syncEngine;
    this.cache = new Map(ENTITY_TYPES.map((type) => [type, new Map()]));
    this.listeners = new Set();
    this.ready = false;
  }

  async initialize() {
    await Promise.all(ENTITY_TYPES.map(async (type) => {
      // Tombstones must remain in the in-memory index. Otherwise a deleted
      // Schema 3 entity can disappear from the cache after a restart and its
      // still-retained Schema 2 source row could be projected as live again.
      const rows = await this.local.listEntities(type, { includeDeleted: true });
      this.cache.set(type, new Map(rows.map((row) => [row.id, row])));
    }));
    this.ready = true;
    this.notify("initialize");
    return this.snapshot();
  }

  snapshot() {
    return Object.fromEntries(
      ENTITY_TYPES.map((type) => [
        type,
        [...(this.cache.get(type)?.values() ?? [])].map((row) => structuredClone(row)),
      ]),
    );
  }

  list(entityType, { includeDeleted = false } = {}) {
    const values = [...(this.cache.get(entityType)?.values() ?? [])];
    return values
      .filter((row) => includeDeleted || !row.deleted_at)
      .map((row) => structuredClone(row));
  }

  get(entityType, entityId, { includeDeleted = false } = {}) {
    const row = this.cache.get(entityType)?.get(entityId) ?? null;
    if (!row || (!includeDeleted && row.deleted_at)) return null;
    return structuredClone(row);
  }

  async mutate(entityType, entity, options = {}) {
    if (!this.ready) throw new Error("Flowday repository is not initialized");
    const persisted = await this.local.writeMutation({
      entityType,
      entity: {
        ...entity,
        user_id: this.accountId,
      },
      operation: options.operation || "upsert",
      baseRevision: options.baseRevision,
      clientMutationId: options.clientMutationId,
    });
    // 先完成 IndexedDB transaction，再更新畫面使用的 cache。
    this.cache.get(entityType).set(persisted.id, persisted);
    this.notify(options.operation || "upsert", { entityType, entity: persisted });
    this.syncEngine?.schedule?.("local-mutation");
    return structuredClone(persisted);
  }

  async remove(entityType, entityId) {
    const existing = this.get(entityType, entityId);
    if (!existing) return null;
    return this.mutate(entityType, existing, {
      operation: "delete",
      baseRevision: existing.revision,
    });
  }

  async mutateBatch(mutations = []) {
    if (!this.ready) throw new Error("Flowday repository is not initialized");
    const persisted = await this.local.writeMutationBatch(
      mutations.map((mutation) => ({
        ...mutation,
        entity: {
          ...mutation.entity,
          user_id: this.accountId,
        },
      })),
    );
    persisted.forEach((entity, index) => {
      this.cache.get(mutations[index].entityType).set(entity.id, entity);
    });
    this.notify("batch", {
      mutations: mutations.map((mutation, index) => ({
        entityType: mutation.entityType,
        entity: persisted[index],
        operation: mutation.operation || "upsert",
      })),
    });
    this.syncEngine?.schedule?.("local-batch");
    return persisted.map((entity) => structuredClone(entity));
  }

  async restore(entityType, entityId) {
    const persisted = await this.local.restoreEntity(entityType, entityId);
    if (!persisted) return null;
    this.cache.get(entityType).set(persisted.id, persisted);
    this.notify("restore", { entityType, entity: persisted });
    this.syncEngine?.schedule?.("local-restore");
    return structuredClone(persisted);
  }

  async permanentlyDelete(entityType, entityId) {
    await this.local.permanentlyDelete(entityType, entityId);
    this.cache.get(entityType)?.delete(entityId);
    this.notify("permanent-delete", { entityType, entityId });
    return true;
  }

  async restoreSnapshot(snapshot, { reason = "restore-snapshot" } = {}) {
    const mutations = [];
    for (const entityType of ENTITY_TYPES) {
      const targetRows = new Map((snapshot?.[entityType] ?? []).map((row) => [row.id, row]));
      const currentRows = this.list(entityType, { includeDeleted: true });
      currentRows.forEach((row) => {
        if (!targetRows.has(row.id) && !row.deleted_at) {
          mutations.push({
            entityType,
            operation: "delete",
            baseRevision: row.revision,
            entity: row,
          });
        }
      });
      targetRows.forEach((row) => {
        const current = this.get(entityType, row.id, { includeDeleted: true });
        mutations.push({
          entityType,
          operation: row.deleted_at ? "delete" : "upsert",
          baseRevision: current?.revision ?? 0,
          entity: { ...row, user_id: this.accountId },
        });
      });
    }
    if (mutations.length) await this.mutateBatch(mutations);
    await this.local.putMetadata("lastRestore", {
      at: new Date().toISOString(),
      reason,
      mutationCount: mutations.length,
    });
    return { ok: true, mutationCount: mutations.length };
  }

  async applyRemoteRows(entityType, rows, {
    protectedEntityIds = new Set(),
    force = false,
  } = {}) {
    const collection = this.cache.get(entityType);
    let changed = false;
    let semanticChanged = false;
    for (const row of rows) {
      if (row.user_id !== this.accountId) continue;
      if (!force && protectedEntityIds.has(row.id)) continue;
      const local = collection.get(row.id);
      if (!local || Number(row.revision) > Number(local.revision)) {
        if (!local || !semanticallyEqualEntities(local, row)) semanticChanged = true;
        const persisted = await this.local.applyRemoteEntity({
          entityType,
          entity: row,
          createSnapshot: Boolean(local),
        });
        collection.set(row.id, persisted);
        changed = true;
      }
    }
    if (semanticChanged) this.notify("remote", { entityType });
    return changed;
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  notify(action, detail = {}) {
    this.listeners.forEach((listener) => {
      try {
        listener(this.snapshot(), action, detail);
      } catch {
        // Repository subscriber 不可阻斷 durable write。
      }
    });
  }
}
