import { RUNTIME_CONFIG } from "../config/runtime-config.js";
import {
  LOCAL_DB_SCHEMA_VERSION,
  LOCAL_STORES,
  accountEntityKey,
  accountScopedKey,
  normalizePrivateEntity,
} from "./schema.js";

export function localDatabaseName(
  appId = RUNTIME_CONFIG.appId,
  schemaVersion = LOCAL_DB_SCHEMA_VERSION,
) {
  return `${appId}:flowday-local-v${schemaVersion}`;
}

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.addEventListener("success", () => resolve(request.result), { once: true });
    request.addEventListener("error", () => reject(request.error), { once: true });
  });
}

function transactionDone(transaction) {
  return new Promise((resolve, reject) => {
    transaction.addEventListener("complete", () => resolve(), { once: true });
    transaction.addEventListener("abort", () => reject(transaction.error), { once: true });
    transaction.addEventListener("error", () => reject(transaction.error), { once: true });
  });
}

function createSchema(database) {
  const accounts = database.createObjectStore(LOCAL_STORES.accounts, { keyPath: "id" });
  accounts.createIndex("lastAuthenticatedAt", "lastAuthenticatedAt");

  const entities = database.createObjectStore(LOCAL_STORES.entities, { keyPath: "_key" });
  entities.createIndex("accountId", "_accountId");
  entities.createIndex("accountType", ["_accountId", "_entityType"]);
  entities.createIndex("accountUpdatedAt", ["_accountId", "updated_at"]);
  entities.createIndex("accountDeletedAt", ["_accountId", "deleted_at"]);

  database.createObjectStore(LOCAL_STORES.metadata, { keyPath: "key" });

  const outbox = database.createObjectStore(LOCAL_STORES.outbox, {
    keyPath: "sequence",
    autoIncrement: true,
  });
  outbox.createIndex("accountId", "accountId");
  outbox.createIndex("accountStatus", ["accountId", "status"]);
  outbox.createIndex("mutationId", "clientMutationId", { unique: true });

  const conflicts = database.createObjectStore(LOCAL_STORES.conflicts, { keyPath: "key" });
  conflicts.createIndex("accountId", "accountId");
  conflicts.createIndex("accountResolved", ["accountId", "resolvedAt"]);

  const snapshots = database.createObjectStore(LOCAL_STORES.snapshots, { keyPath: "key" });
  snapshots.createIndex("accountCreatedAt", ["accountId", "createdAt"]);

  const journal = database.createObjectStore(LOCAL_STORES.migrationJournal, { keyPath: "key" });
  journal.createIndex("accountId", "accountId");
  journal.createIndex("accountChecksum", ["accountId", "checksum"], { unique: true });

  const trash = database.createObjectStore(LOCAL_STORES.trash, { keyPath: "key" });
  trash.createIndex("accountId", "accountId");
  trash.createIndex("accountDeletedAt", ["accountId", "deletedAt"]);

  const drafts = database.createObjectStore(LOCAL_STORES.drafts, { keyPath: "key" });
  drafts.createIndex("accountId", "accountId");
}

function openTargetDatabase({
  indexedDB = globalThis.indexedDB,
  appId = RUNTIME_CONFIG.appId,
} = {}) {
  if (!indexedDB) return Promise.reject(new Error("IndexedDB is not available"));
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(localDatabaseName(appId), LOCAL_DB_SCHEMA_VERSION);
    request.addEventListener("upgradeneeded", (event) => {
      const database = request.result;
      if (event.oldVersion === 0) createSchema(database);
    });
    request.addEventListener("success", () => resolve(request.result), { once: true });
    request.addEventListener("error", () => reject(request.error), { once: true });
    request.addEventListener("blocked", () => reject(new Error("IndexedDB upgrade is blocked")), {
      once: true,
    });
  });
}

function openExistingDatabase(indexedDB, name) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name);
    let missing = false;
    request.addEventListener("upgradeneeded", (event) => {
      missing = event.oldVersion === 0;
      request.transaction?.abort();
    }, { once: true });
    request.addEventListener("success", () => resolve(request.result), { once: true });
    request.addEventListener("error", () => {
      if (missing && request.error?.name === "AbortError") {
        resolve(null);
        return;
      }
      reject(request.error);
    }, { once: true });
    request.addEventListener("blocked", () => {
      reject(new Error("Legacy IndexedDB inspection is blocked"));
    }, { once: true });
  });
}

async function readDatabaseSnapshot(database) {
  const storeNames = Object.values(LOCAL_STORES)
    .filter((storeName) => database.objectStoreNames.contains(storeName));
  if (!storeNames.length) return {};
  const transaction = database.transaction(storeNames, "readonly");
  const entries = await Promise.all(storeNames.map(async (storeName) => [
    storeName,
    await requestResult(transaction.objectStore(storeName).getAll()),
  ]));
  await transactionDone(transaction);
  return Object.fromEntries(entries);
}

async function copyLegacyDatabase({
  indexedDB,
  appId,
  target,
  sourceVersion,
}) {
  const sourceName = localDatabaseName(appId, sourceVersion);
  const markerKey = `system|local-schema-copy:${sourceName}`;
  const markerTransaction = target.transaction(LOCAL_STORES.metadata, "readonly");
  const marker = await requestResult(
    markerTransaction.objectStore(LOCAL_STORES.metadata).get(markerKey),
  );
  await transactionDone(markerTransaction);
  if (marker?.status === "completed") return marker;

  const source = await openExistingDatabase(indexedDB, sourceName);
  if (!source) return null;
  try {
    const snapshot = await readDatabaseSnapshot(source);
    const rowCount = Object.values(snapshot)
      .reduce((total, rows) => total + rows.length, 0);
    if (!rowCount) return null;

    const storeNames = Object.keys(snapshot)
      .filter((storeName) => target.objectStoreNames.contains(storeName));
    const transaction = target.transaction(
      [...new Set([...storeNames, LOCAL_STORES.metadata])],
      "readwrite",
    );
    for (const storeName of storeNames) {
      const store = transaction.objectStore(storeName);
      for (const row of snapshot[storeName]) store.put(structuredClone(row));
    }
    const completedAt = new Date().toISOString();
    const completedMarker = {
      key: markerKey,
      accountId: null,
      value: {
        status: "completed",
        sourceName,
        sourceVersion,
        targetVersion: LOCAL_DB_SCHEMA_VERSION,
        rowCount,
        completedAt,
      },
      status: "completed",
      sourceName,
      sourceVersion,
      targetVersion: LOCAL_DB_SCHEMA_VERSION,
      rowCount,
      updatedAt: completedAt,
    };
    transaction.objectStore(LOCAL_STORES.metadata).put(completedMarker);
    await transactionDone(transaction);
    return completedMarker;
  } finally {
    source.close();
  }
}

export async function openLocalDatabase({
  indexedDB = globalThis.indexedDB,
  appId = RUNTIME_CONFIG.appId,
} = {}) {
  const target = await openTargetDatabase({ indexedDB, appId });
  try {
    if (LOCAL_DB_SCHEMA_VERSION >= 3) {
      await copyLegacyDatabase({
        indexedDB,
        appId,
        target,
        sourceVersion: 2,
      });
    }
    return target;
  } catch (error) {
    target.close();
    throw error;
  }
}

export class FlowdayLocalDatabase {
  constructor(database, { accountId, deviceId } = {}) {
    if (!database) throw new TypeError("IndexedDB database is required");
    if (!accountId) throw new TypeError("accountId is required");
    this.database = database;
    this.accountId = accountId;
    this.deviceId = deviceId || null;
  }

  close() {
    this.database.close();
  }

  async putAccount(account) {
    const transaction = this.database.transaction(LOCAL_STORES.accounts, "readwrite");
    transaction.objectStore(LOCAL_STORES.accounts).put({
      ...structuredClone(account),
      id: this.accountId,
    });
    await transactionDone(transaction);
  }

  async getAccount() {
    const transaction = this.database.transaction(LOCAL_STORES.accounts, "readonly");
    const value = await requestResult(
      transaction.objectStore(LOCAL_STORES.accounts).get(this.accountId),
    );
    await transactionDone(transaction);
    return value ?? null;
  }

  async getEntity(entityType, entityId, { includeDeleted = false } = {}) {
    const transaction = this.database.transaction(LOCAL_STORES.entities, "readonly");
    const value = await requestResult(
      transaction.objectStore(LOCAL_STORES.entities).get(
        accountEntityKey(this.accountId, entityType, entityId),
      ),
    );
    await transactionDone(transaction);
    if (!value || (!includeDeleted && value.deleted_at)) return null;
    return value;
  }

  async listEntities(entityType, { includeDeleted = false } = {}) {
    const transaction = this.database.transaction(LOCAL_STORES.entities, "readonly");
    const index = transaction.objectStore(LOCAL_STORES.entities).index("accountType");
    const rows = await requestResult(
      index.getAll(IDBKeyRange.only([this.accountId, entityType])),
    );
    await transactionDone(transaction);
    return rows
      .filter((row) => includeDeleted || !row.deleted_at)
      .sort((a, b) => String(a.updated_at).localeCompare(String(b.updated_at)));
  }

  async writeMutation({
    entityType,
    entity,
    operation = "upsert",
    baseRevision,
    clientMutationId = crypto.randomUUID(),
    createSnapshot = true,
  }) {
    const stores = [
      LOCAL_STORES.entities,
      LOCAL_STORES.outbox,
      LOCAL_STORES.snapshots,
      LOCAL_STORES.trash,
    ];
    const transaction = this.database.transaction(stores, "readwrite");
    const entityStore = transaction.objectStore(LOCAL_STORES.entities);
    const outboxStore = transaction.objectStore(LOCAL_STORES.outbox);
    const snapshots = transaction.objectStore(LOCAL_STORES.snapshots);
    const trash = transaction.objectStore(LOCAL_STORES.trash);
    const key = accountEntityKey(this.accountId, entityType, entity.id);
    const previous = await requestResult(entityStore.get(key));
    const now = new Date().toISOString();
    const normalized = normalizePrivateEntity({
      ...entity,
      client_mutation_id: clientMutationId,
      last_modified_device_id: this.deviceId,
      updated_at: now,
      deleted_at: operation === "delete" ? now : entity.deleted_at ?? null,
    }, {
      accountId: this.accountId,
      entityType,
      now,
    });

    if (createSnapshot && previous) {
      snapshots.put({
        key: accountScopedKey(this.accountId, `snapshot:${clientMutationId}`),
        accountId: this.accountId,
        createdAt: now,
        reason: operation,
        entityType,
        entityId: entity.id,
        value: previous,
      });
    }

    entityStore.put(normalized);
    if (normalized.deleted_at) {
      trash.put({
        key,
        accountId: this.accountId,
        entityType,
        entityId: normalized.id,
        deletedAt: normalized.deleted_at,
        value: normalized,
      });
    } else {
      trash.delete(key);
    }
    outboxStore.add({
      accountId: this.accountId,
      entityType,
      entityId: normalized.id,
      operation,
      baseRevision: Number.isFinite(baseRevision)
        ? Number(baseRevision)
        : Number(previous?.revision) || 0,
      clientMutationId,
      payload: normalized,
      baseEntity: previous ? structuredClone(previous) : null,
      status: "pending",
      attempts: 0,
      createdAt: now,
      nextAttemptAt: now,
      lastError: null,
    });

    await transactionDone(transaction);
    return normalized;
  }

  async writeMutationBatch(mutations = []) {
    if (!mutations.length) return [];
    const stores = [
      LOCAL_STORES.entities,
      LOCAL_STORES.outbox,
      LOCAL_STORES.snapshots,
      LOCAL_STORES.trash,
    ];
    const transaction = this.database.transaction(stores, "readwrite");
    const entityStore = transaction.objectStore(LOCAL_STORES.entities);
    const outboxStore = transaction.objectStore(LOCAL_STORES.outbox);
    const snapshots = transaction.objectStore(LOCAL_STORES.snapshots);
    const trash = transaction.objectStore(LOCAL_STORES.trash);
    const results = [];
    for (const mutation of mutations) {
      const {
        entityType,
        entity,
        operation = "upsert",
        baseRevision,
        clientMutationId = crypto.randomUUID(),
        createSnapshot = true,
      } = mutation;
      const key = accountEntityKey(this.accountId, entityType, entity.id);
      const previous = await requestResult(entityStore.get(key));
      const now = new Date().toISOString();
      const normalized = normalizePrivateEntity({
        ...entity,
        client_mutation_id: clientMutationId,
        last_modified_device_id: this.deviceId,
        updated_at: now,
        deleted_at: operation === "delete" ? now : entity.deleted_at ?? null,
      }, {
        accountId: this.accountId,
        entityType,
        now,
      });
      if (createSnapshot && previous) {
        snapshots.put({
          key: accountScopedKey(this.accountId, `snapshot:${clientMutationId}`),
          accountId: this.accountId,
          createdAt: now,
          reason: operation,
          entityType,
          entityId: entity.id,
          value: previous,
        });
      }
      entityStore.put(normalized);
      if (normalized.deleted_at) {
        trash.put({
          key,
          accountId: this.accountId,
          entityType,
          entityId: normalized.id,
          deletedAt: normalized.deleted_at,
          value: normalized,
        });
      } else {
        trash.delete(key);
      }
      outboxStore.add({
        accountId: this.accountId,
        entityType,
        entityId: normalized.id,
        operation,
        baseRevision: Number.isFinite(baseRevision)
          ? Number(baseRevision)
          : Number(previous?.revision) || 0,
        clientMutationId,
        payload: normalized,
        baseEntity: previous ? structuredClone(previous) : null,
        status: "pending",
        attempts: 0,
        createdAt: now,
        nextAttemptAt: now,
        lastError: null,
      });
      results.push(normalized);
    }
    await transactionDone(transaction);
    return results;
  }

  async applyRemoteEntity({
    entityType,
    entity,
    createSnapshot = true,
  }) {
    const transaction = this.database.transaction(
      [LOCAL_STORES.entities, LOCAL_STORES.snapshots, LOCAL_STORES.trash],
      "readwrite",
    );
    const entityStore = transaction.objectStore(LOCAL_STORES.entities);
    const snapshots = transaction.objectStore(LOCAL_STORES.snapshots);
    const trash = transaction.objectStore(LOCAL_STORES.trash);
    const key = accountEntityKey(this.accountId, entityType, entity.id);
    const previous = await requestResult(entityStore.get(key));
    const normalized = normalizePrivateEntity(entity, {
      accountId: this.accountId,
      entityType,
      now: entity.updated_at || new Date().toISOString(),
    });
    if (createSnapshot && previous) {
      snapshots.put({
        key: accountScopedKey(
          this.accountId,
          `snapshot:remote:${entity.client_mutation_id || crypto.randomUUID()}`,
        ),
        accountId: this.accountId,
        createdAt: new Date().toISOString(),
        reason: "remote-update",
        entityType,
        entityId: entity.id,
        value: previous,
      });
    }
    entityStore.put(normalized);
    if (normalized.deleted_at) {
      trash.put({
        key,
        accountId: this.accountId,
        entityType,
        entityId: normalized.id,
        deletedAt: normalized.deleted_at,
        value: normalized,
      });
    } else {
      trash.delete(key);
    }
    await transactionDone(transaction);
    return normalized;
  }

  async restoreEntity(entityType, entityId) {
    const entity = await this.getEntity(entityType, entityId, { includeDeleted: true });
    if (!entity) return null;
    return this.writeMutation({
      entityType,
      entity: { ...entity, deleted_at: null },
      operation: "restore",
      baseRevision: entity.revision,
    });
  }

  async listOutbox({ status } = {}) {
    const transaction = this.database.transaction(LOCAL_STORES.outbox, "readonly");
    const store = transaction.objectStore(LOCAL_STORES.outbox);
    const rows = status
      ? await requestResult(
        store.index("accountStatus").getAll(IDBKeyRange.only([this.accountId, status])),
      )
      : await requestResult(store.index("accountId").getAll(this.accountId));
    await transactionDone(transaction);
    return rows.sort((a, b) => a.sequence - b.sequence);
  }

  async updateOutbox(sequence, updates) {
    const transaction = this.database.transaction(LOCAL_STORES.outbox, "readwrite");
    const store = transaction.objectStore(LOCAL_STORES.outbox);
    const current = await requestResult(store.get(sequence));
    if (!current || current.accountId !== this.accountId) {
      transaction.abort();
      throw new Error("Outbox mutation does not belong to the active account");
    }
    store.put({ ...current, ...structuredClone(updates) });
    await transactionDone(transaction);
  }

  async removeOutbox(sequence) {
    const transaction = this.database.transaction(LOCAL_STORES.outbox, "readwrite");
    const store = transaction.objectStore(LOCAL_STORES.outbox);
    const current = await requestResult(store.get(sequence));
    if (current?.accountId === this.accountId) store.delete(sequence);
    await transactionDone(transaction);
  }

  async putConflict(conflict) {
    const transaction = this.database.transaction(LOCAL_STORES.conflicts, "readwrite");
    const key = accountScopedKey(this.accountId, `conflict:${conflict.entityType}:${conflict.entityId}`);
    transaction.objectStore(LOCAL_STORES.conflicts).put({
      ...structuredClone(conflict),
      key,
      accountId: this.accountId,
      createdAt: conflict.createdAt || new Date().toISOString(),
      resolvedAt: conflict.resolvedAt || null,
    });
    await transactionDone(transaction);
    return key;
  }

  async listConflicts({ unresolvedOnly = true } = {}) {
    const transaction = this.database.transaction(LOCAL_STORES.conflicts, "readonly");
    const rows = await requestResult(
      transaction.objectStore(LOCAL_STORES.conflicts).index("accountId").getAll(this.accountId),
    );
    await transactionDone(transaction);
    return rows.filter((row) => !unresolvedOnly || !row.resolvedAt);
  }

  async resolveConflict(key, {
    resolution,
    removeMutationSequence = null,
  } = {}) {
    const stores = [LOCAL_STORES.conflicts, LOCAL_STORES.outbox];
    const transaction = this.database.transaction(stores, "readwrite");
    const conflicts = transaction.objectStore(LOCAL_STORES.conflicts);
    const current = await requestResult(conflicts.get(key));
    if (!current || current.accountId !== this.accountId) {
      transaction.abort();
      throw new Error("同步衝突不存在或不屬於目前帳號");
    }
    conflicts.put({
      ...current,
      resolution,
      resolvedAt: new Date().toISOString(),
    });
    if (removeMutationSequence !== null) {
      transaction.objectStore(LOCAL_STORES.outbox).delete(removeMutationSequence);
    }
    await transactionDone(transaction);
  }

  async putMetadata(id, value) {
    const transaction = this.database.transaction(LOCAL_STORES.metadata, "readwrite");
    transaction.objectStore(LOCAL_STORES.metadata).put({
      key: accountScopedKey(this.accountId, id),
      accountId: this.accountId,
      value: structuredClone(value),
      updatedAt: new Date().toISOString(),
    });
    await transactionDone(transaction);
  }

  async getMetadata(id) {
    const transaction = this.database.transaction(LOCAL_STORES.metadata, "readonly");
    const row = await requestResult(
      transaction.objectStore(LOCAL_STORES.metadata).get(accountScopedKey(this.accountId, id)),
    );
    await transactionDone(transaction);
    return row?.value ?? null;
  }

  async removeMetadata(id) {
    const transaction = this.database.transaction(LOCAL_STORES.metadata, "readwrite");
    transaction.objectStore(LOCAL_STORES.metadata).delete(accountScopedKey(this.accountId, id));
    await transactionDone(transaction);
  }

  async listTrash() {
    const transaction = this.database.transaction(LOCAL_STORES.trash, "readonly");
    const rows = await requestResult(
      transaction.objectStore(LOCAL_STORES.trash).index("accountId").getAll(this.accountId),
    );
    await transactionDone(transaction);
    return rows.sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
  }

  async permanentlyDelete(entityType, entityId) {
    const key = accountEntityKey(this.accountId, entityType, entityId);
    const transaction = this.database.transaction(
      [LOCAL_STORES.entities, LOCAL_STORES.trash, LOCAL_STORES.outbox],
      "readwrite",
    );
    transaction.objectStore(LOCAL_STORES.entities).delete(key);
    transaction.objectStore(LOCAL_STORES.trash).delete(key);
    const outbox = transaction.objectStore(LOCAL_STORES.outbox);
    const rows = await requestResult(outbox.index("accountId").getAll(this.accountId));
    rows
      .filter((row) => row.entityType === entityType && row.entityId === entityId)
      .forEach((row) => outbox.delete(row.sequence));
    await transactionDone(transaction);
  }

  async putMigrationJournal(entry) {
    const transaction = this.database.transaction(LOCAL_STORES.migrationJournal, "readwrite");
    const record = {
      ...structuredClone(entry),
      key: accountScopedKey(this.accountId, `migration:${entry.checksum}`),
      accountId: this.accountId,
      createdAt: entry.createdAt || new Date().toISOString(),
    };
    transaction.objectStore(LOCAL_STORES.migrationJournal).put(record);
    await transactionDone(transaction);
    return record;
  }

  async findMigrationByChecksum(checksum) {
    const transaction = this.database.transaction(LOCAL_STORES.migrationJournal, "readonly");
    const row = await requestResult(
      transaction.objectStore(LOCAL_STORES.migrationJournal)
        .index("accountChecksum")
        .get([this.accountId, checksum]),
    );
    await transactionDone(transaction);
    return row ?? null;
  }

  async putDraft(id, value) {
    const transaction = this.database.transaction(LOCAL_STORES.drafts, "readwrite");
    transaction.objectStore(LOCAL_STORES.drafts).put({
      key: accountScopedKey(this.accountId, id),
      accountId: this.accountId,
      value: structuredClone(value),
      updatedAt: new Date().toISOString(),
    });
    await transactionDone(transaction);
  }

  async getDraft(id) {
    const transaction = this.database.transaction(LOCAL_STORES.drafts, "readonly");
    const row = await requestResult(
      transaction.objectStore(LOCAL_STORES.drafts).get(accountScopedKey(this.accountId, id)),
    );
    await transactionDone(transaction);
    return row?.value ?? null;
  }

  async clearAccountData() {
    const stores = Object.values(LOCAL_STORES);
    const transaction = this.database.transaction(stores, "readwrite");
    for (const storeName of stores) {
      const store = transaction.objectStore(storeName);
      if (storeName === LOCAL_STORES.accounts) {
        store.delete(this.accountId);
        continue;
      }
      const index = store.indexNames.contains("accountId") ? store.index("accountId") : null;
      const rows = index
        ? await requestResult(index.getAll(this.accountId))
        : (await requestResult(store.getAll()))
          .filter((row) => row?.accountId === this.accountId);
      const keyPath = store.keyPath;
      rows.forEach((row) => {
        const key = typeof keyPath === "string" ? row[keyPath] : null;
        if (key !== null && key !== undefined) store.delete(key);
      });
    }
    await transactionDone(transaction);
  }
}

export async function createLocalDatabase(options = {}) {
  const database = await openLocalDatabase(options);
  return new FlowdayLocalDatabase(database, options);
}

export async function listLocalAccounts(options = {}) {
  const database = await openLocalDatabase(options);
  try {
    const transaction = database.transaction(LOCAL_STORES.accounts, "readonly");
    const rows = await requestResult(transaction.objectStore(LOCAL_STORES.accounts).getAll());
    await transactionDone(transaction);
    return rows.sort((a, b) =>
      String(b.lastAuthenticatedAt ?? "").localeCompare(String(a.lastAuthenticatedAt ?? "")));
  } finally {
    database.close();
  }
}
