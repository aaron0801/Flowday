import { ENTITY_TYPES } from "../data/schema.js";

const CLOUD_TABLES = Object.freeze(
  ENTITY_TYPES.filter((type) => !["profiles"].includes(type)),
);

const RETRY_DELAYS = [1000, 5000, 15000, 60000, 300000];

function cloudPayload(entity) {
  return Object.fromEntries(
    Object.entries(entity)
      .filter(([key]) => !key.startsWith("_"))
      .filter(([key]) => key !== "user_id"),
  );
}

function nextRetry(attempts, now = Date.now()) {
  const delay = RETRY_DELAYS[Math.min(attempts, RETRY_DELAYS.length - 1)];
  return new Date(now + delay).toISOString();
}

const MERGE_IGNORED_KEYS = new Set([
  "revision",
  "updated_at",
  "client_mutation_id",
  "last_modified_device_id",
  "_key",
  "_entityType",
  "_accountId",
]);

function sameValue(left, right) {
  return JSON.stringify(left) === JSON.stringify(right);
}

export function threeWayMerge(baseEntity, localEntity, serverEntity) {
  if (!baseEntity || !localEntity || !serverEntity) {
    return { canMerge: false, merged: null, conflictingFields: ["missing-base"] };
  }
  const merged = { ...serverEntity };
  const conflictingFields = [];
  const keys = new Set([
    ...Object.keys(baseEntity),
    ...Object.keys(localEntity),
    ...Object.keys(serverEntity),
  ]);
  for (const key of keys) {
    if (MERGE_IGNORED_KEYS.has(key)) continue;
    const base = baseEntity[key];
    const local = localEntity[key];
    const server = serverEntity[key];
    if (sameValue(local, server) || sameValue(local, base)) {
      merged[key] = server;
    } else if (sameValue(server, base)) {
      merged[key] = local;
    } else {
      conflictingFields.push(key);
    }
  }
  return {
    canMerge: conflictingFields.length === 0,
    merged: conflictingFields.length ? null : merged,
    conflictingFields,
  };
}

export class SyncEngine {
  constructor({
    client,
    repository,
    localDatabase,
    accountId,
    isOnline = () => navigator.onLine !== false,
  }) {
    this.client = client;
    this.repository = repository;
    this.local = localDatabase;
    this.accountId = accountId;
    this.isOnline = isOnline;
    this.status = "idle";
    this.lastSuccessfulSync = null;
    this.timer = null;
    this.running = null;
    this.channel = null;
    this.listeners = new Set();
  }

  state() {
    return {
      status: this.status,
      lastSuccessfulSync: this.lastSuccessfulSync,
    };
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  setStatus(status) {
    this.status = status;
    const state = this.state();
    this.listeners.forEach((listener) => listener(state));
  }

  schedule(reason = "scheduled", delay = 250) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.sync(reason), delay);
  }

  async sync(reason = "manual") {
    if (this.running) return this.running;
    if (!this.isOnline()) {
      this.setStatus("offline");
      return { ok: false, offline: true };
    }
    if (!this.client) {
      this.setStatus("cloud-unavailable");
      return { ok: false, unavailable: true };
    }
    this.running = this.runSync(reason).finally(() => {
      this.running = null;
    });
    return this.running;
  }

  async runSync(reason) {
    this.setStatus("syncing");
    try {
      await this.flushOutbox();
      await this.pullAll();
      this.lastSuccessfulSync = new Date().toISOString();
      await this.local.putMetadata("lastSuccessfulSync", {
        at: this.lastSuccessfulSync,
        reason,
      });
      const conflicts = await this.local.listConflicts();
      this.setStatus(conflicts.length ? "conflict" : "synced");
      return { ok: true, conflicts: conflicts.length };
    } catch (error) {
      this.setStatus("failed");
      return { ok: false, error };
    }
  }

  async flushOutbox() {
    const pending = await this.local.listOutbox({ status: "pending" });
    for (const mutation of pending) {
      if (new Date(mutation.nextAttemptAt).getTime() > Date.now()) continue;
      await this.local.updateOutbox(mutation.sequence, { status: "sending" });
      try {
        const { data, error } = await this.client.rpc("apply_entity_mutation", {
          entity_type: mutation.entityType,
          entity_id: mutation.entityId,
          base_revision: mutation.baseRevision,
          client_mutation_id: mutation.clientMutationId,
          payload: cloudPayload(mutation.payload),
        });
        if (error) throw error;
        if (data?.status === "conflict") {
          await this.local.putConflict({
            entityType: mutation.entityType,
            entityId: mutation.entityId,
            baseRevision: mutation.baseRevision,
            baseEntity: mutation.baseEntity,
            localEntity: mutation.payload,
            serverEntity: data.server_entity,
            serverRevision: data.server_revision,
            mutationSequence: mutation.sequence,
          });
          await this.local.updateOutbox(mutation.sequence, { status: "conflict" });
          continue;
        }
        await this.local.removeOutbox(mutation.sequence);
      } catch (error) {
        const attempts = mutation.attempts + 1;
        await this.local.updateOutbox(mutation.sequence, {
          status: "pending",
          attempts,
          nextAttemptAt: nextRetry(attempts),
          lastError: String(error?.message ?? error).slice(0, 300),
        });
        throw error;
      }
    }
  }

  async pullAll() {
    for (const table of CLOUD_TABLES) {
      const { data, error } = await this.client
        .from(table)
        .select("*")
        .eq("user_id", this.accountId);
      if (error) throw error;
      await this.repository.applyRemoteRows(table, data ?? []);
    }
  }

  async resolveConflict(conflictKey, strategy) {
    const conflicts = await this.local.listConflicts();
    const conflict = conflicts.find((item) => item.key === conflictKey);
    if (!conflict) throw new Error("找不到同步衝突");
    if (strategy === "cloud") {
      if (!conflict.serverEntity) throw new Error("雲端版本已不存在");
      await this.repository.applyRemoteRows(conflict.entityType, [conflict.serverEntity]);
      await this.local.resolveConflict(conflict.key, {
        resolution: "cloud",
        removeMutationSequence: conflict.mutationSequence,
      });
    } else if (strategy === "local") {
      await this.local.resolveConflict(conflict.key, {
        resolution: "local",
        removeMutationSequence: conflict.mutationSequence,
      });
      await this.repository.mutate(conflict.entityType, {
        ...conflict.localEntity,
        revision: conflict.serverRevision ?? 0,
      }, {
        baseRevision: conflict.serverRevision ?? 0,
      });
    } else if (strategy === "merge") {
      const result = threeWayMerge(
        conflict.baseEntity,
        conflict.localEntity,
        conflict.serverEntity,
      );
      if (!result.canMerge) throw new Error("同一欄位同時被修改，需要手動選擇版本");
      await this.local.resolveConflict(conflict.key, {
        resolution: "merge",
        removeMutationSequence: conflict.mutationSequence,
      });
      await this.repository.mutate(conflict.entityType, {
        ...result.merged,
        revision: conflict.serverRevision ?? 0,
      }, {
        baseRevision: conflict.serverRevision ?? 0,
      });
    } else {
      throw new TypeError("未知的衝突處理方式");
    }
    return this.sync("conflict-resolution");
  }

  startRealtime() {
    if (!this.client || this.channel) return;
    let channel = this.client.channel(`flowday-sync-${this.accountId}`);
    for (const table of CLOUD_TABLES) {
      channel = channel.on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table,
          filter: `user_id=eq.${this.accountId}`,
        },
        () => this.schedule("realtime", 100),
      );
    }
    this.channel = channel.subscribe((status) => {
      if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
        this.setStatus("realtime-unavailable");
      }
    });
  }

  async stop() {
    clearTimeout(this.timer);
    if (this.channel) await this.client?.removeChannel?.(this.channel);
    this.channel = null;
  }
}

export { cloudPayload, nextRetry };
