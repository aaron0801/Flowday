import {
  CLOUD_DB_SCHEMA_VERSION,
  entityTypesForCloudSchema,
} from "../data/schema.js";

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
    cloudSchemaVersion = CLOUD_DB_SCHEMA_VERSION,
  }) {
    this.client = client;
    this.repository = repository;
    this.local = localDatabase;
    this.accountId = accountId;
    this.isOnline = isOnline;
    this.cloudSchemaVersion = Number(cloudSchemaVersion) || 1;
    this.cloudTables = entityTypesForCloudSchema(this.cloudSchemaVersion)
      .filter((type) => type !== "profiles");
    this.status = "idle";
    this.lastSuccessfulSync = null;
    this.pendingOutbox = 0;
    this.timer = null;
    this.running = null;
    this.channel = null;
    this.listeners = new Set();
    this.stopped = false;
  }

  state() {
    return {
      status: this.status,
      lastSuccessfulSync: this.lastSuccessfulSync,
      pendingOutbox: this.pendingOutbox,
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
    if (this.stopped) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.sync(reason), delay);
  }

  async sync(reason = "manual") {
    if (this.stopped) return { ok: false, stopped: true };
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
      const [conflicts, remainingOutbox] = await Promise.all([
        this.local.listConflicts(),
        this.local.listOutbox(),
      ]);
      this.pendingOutbox = remainingOutbox
        .filter((mutation) => mutation.status !== "conflict")
        .length;
      this.setStatus(
        conflicts.length
          ? "conflict"
          : this.pendingOutbox
            ? "waiting-sync"
            : "synced",
      );
      return {
        ok: true,
        fullySynced: conflicts.length === 0 && this.pendingOutbox === 0,
        conflicts: conflicts.length,
        pending: this.pendingOutbox,
      };
    } catch (error) {
      this.setStatus("failed");
      return { ok: false, error };
    }
  }

  async flushOutbox() {
    const pending = await this.local.listOutbox({ status: "pending" });
    for (let index = 0; index < pending.length; index += 1) {
      const mutation = pending[index];
      if (!this.cloudTables.includes(mutation.entityType)) {
        // Keep newer local entities pending until the matching additive cloud
        // migration is explicitly enabled. Never discard or downgrade them.
        continue;
      }
      if (new Date(mutation.nextAttemptAt).getTime() > Date.now()) continue;
      await this.local.updateOutbox(mutation.sequence, { status: "sending" });
      try {
        const rpcName = this.cloudSchemaVersion >= 2
          ? "apply_entity_mutation_v2"
          : "apply_entity_mutation";
        const { data, error } = await this.client.rpc(rpcName, {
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
        const serverRevision = Number(data?.entity?.revision ?? data?.server_revision);
        if (Number.isFinite(serverRevision)) {
          const nextMutation = pending
            .slice(index + 1)
            .find((candidate) => (
              candidate.entityType === mutation.entityType
              && candidate.entityId === mutation.entityId
              && candidate.status === "pending"
            ));
          if (nextMutation) {
            const baseEntity = {
              ...mutation.payload,
              ...(data?.entity ?? {}),
              revision: serverRevision,
            };
            nextMutation.baseRevision = serverRevision;
            nextMutation.baseEntity = baseEntity;
            await this.local.updateOutbox(nextMutation.sequence, {
              baseRevision: serverRevision,
              baseEntity,
            });
          }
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
    const pageSize = 500;
    for (const table of this.cloudTables) {
      let offset = 0;
      let hasMore = true;
      while (hasMore) {
        let query = this.client
        .from(table)
        .select("*")
        .eq("user_id", this.accountId);
        const supportsRange = typeof query?.range === "function";
        if (typeof query?.order === "function") query = query.order("id", { ascending: true });
        const { data, error } = supportsRange
          ? await query.range(offset, offset + pageSize - 1)
          : await query;
        if (error) throw error;
        const rows = data ?? [];
        await this.repository.applyRemoteRows(table, rows);
        hasMore = supportsRange && rows.length === pageSize;
        offset += rows.length;
      }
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
    if (!this.client || this.channel || this.stopped) return;
    let channel = this.client.channel(`flowday-sync-${this.accountId}`);
    for (const table of this.cloudTables) {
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
    this.stopped = true;
    clearTimeout(this.timer);
    if (this.channel) await this.client?.removeChannel?.(this.channel);
    this.channel = null;
    await this.running?.catch?.(() => {});
    this.listeners.clear();
  }
}

export { cloudPayload, nextRetry };
