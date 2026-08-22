import {
  CLOUD_DB_SCHEMA_VERSION,
  entityTypesForCloudSchema,
} from "../data/schema.js";
import {
  sameEntityValue,
  semanticallyEqualEntities,
} from "./entity-comparison.js";

const RETRY_DELAYS = [1000, 5000, 15000, 60000, 300000];
const MAX_AUTOMATIC_RETRY_ATTEMPTS = 8;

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
  "created_at",
  "revision",
  "updated_at",
  "client_mutation_id",
  "last_modified_device_id",
  "_key",
  "_entityType",
  "_accountId",
]);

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
    if (sameEntityValue(local, server) || sameEntityValue(local, base)) {
      merged[key] = server;
    } else if (sameEntityValue(server, base)) {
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
    isOnline = () => globalThis.navigator?.onLine !== false,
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
    this.networkStatus = this.isOnline() ? "online" : "offline";
    this.databaseStatus = client ? "unknown" : "unavailable";
    this.realtimeStatus = client ? "idle" : "disabled";
    this.lastError = null;
    this.realtimeError = null;
    this.lastSuccessfulSync = null;
    this.pendingOutbox = 0;
    this.timer = null;
    this.scheduledAt = 0;
    this.realtimeTimer = null;
    this.realtimeAttempts = 0;
    this.running = null;
    this.channel = null;
    this.listeners = new Set();
    this.stopped = false;
  }

  state() {
    return {
      status: this.status,
      syncStatus: this.status,
      networkStatus: this.networkStatus,
      databaseStatus: this.databaseStatus,
      realtimeStatus: this.realtimeStatus,
      lastError: this.lastError,
      realtimeError: this.realtimeError,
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
    this.publish();
  }

  publish() {
    const state = this.state();
    this.listeners.forEach((listener) => listener(state));
  }

  setRealtimeStatus(status, error = null) {
    this.realtimeStatus = status;
    this.realtimeError = error ? String(error?.message ?? error).slice(0, 300) : null;
    this.publish();
  }

  schedule(reason = "scheduled", delay = 250) {
    if (this.stopped) return;
    const dueAt = Date.now() + Math.max(0, Number(delay) || 0);
    if (this.timer && this.scheduledAt && this.scheduledAt <= dueAt) return;
    clearTimeout(this.timer);
    this.scheduledAt = dueAt;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.scheduledAt = 0;
      this.sync(reason).catch((error) => {
        this.databaseStatus = "unavailable";
        this.lastError = String(error?.message ?? error).slice(0, 300);
        this.setStatus("failed");
      });
    }, Math.max(0, dueAt - Date.now()));
  }

  async sync(reason = "manual") {
    if (this.stopped) return { ok: false, stopped: true };
    if (this.running) return this.running;
    clearTimeout(this.timer);
    this.timer = null;
    this.scheduledAt = 0;
    if (!this.isOnline()) {
      this.networkStatus = "offline";
      this.setStatus("offline");
      return { ok: false, offline: true };
    }
    this.networkStatus = "online";
    if (!this.client) {
      this.databaseStatus = "unavailable";
      this.setStatus("cloud-unavailable");
      return { ok: false, unavailable: true };
    }
    this.running = this.runSync(reason).finally(() => {
      this.running = null;
    });
    return this.running;
  }

  async runSync(reason) {
    this.lastError = null;
    this.setStatus("syncing");
    try {
      await this.recoverInterruptedOutbox();
      await this.resolveEquivalentConflicts();
      await this.flushOutbox();
      await this.pullAll();
      this.databaseStatus = "available";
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
      this.databaseStatus = "unavailable";
      this.lastError = String(error?.message ?? error).slice(0, 300);
      let retryDelay = null;
      try {
        retryDelay = await this.nextAutomaticRetryDelay();
      } catch {
        // IndexedDB probe failure is already represented by the failed sync.
      }
      if (retryDelay !== null) this.schedule("retry", retryDelay);
      this.setStatus("failed");
      return { ok: false, error };
    }
  }

  async recoverInterruptedOutbox() {
    const interrupted = await this.local.listOutbox({ status: "sending" });
    for (const mutation of interrupted) {
      await this.local.updateOutbox(mutation.sequence, {
        status: "pending",
        nextAttemptAt: new Date().toISOString(),
        lastError: "上次同步在完成前中斷，已安全排入重試",
      });
    }
    return interrupted.length;
  }

  async nextAutomaticRetryDelay(now = Date.now()) {
    const pending = await this.local.listOutbox({ status: "pending" });
    const retryable = pending.filter((mutation) => (
      Number(mutation.attempts || 0) < MAX_AUTOMATIC_RETRY_ATTEMPTS
      && this.cloudTables.includes(mutation.entityType)
    ));
    if (!retryable.length) return null;
    const nextAt = Math.min(...retryable.map((mutation) => (
      new Date(mutation.nextAttemptAt || 0).getTime() || now
    )));
    return Math.max(0, nextAt - now);
  }

  async resolveEquivalentConflicts() {
    const conflicts = await this.local.listConflicts();
    const outbox = await this.local.listOutbox();
    let resolved = 0;
    for (const conflict of conflicts) {
      if (!conflict.serverEntity) continue;
      if (!semanticallyEqualEntities(conflict.localEntity, conflict.serverEntity)) continue;
      const followingMutation = outbox.find((mutation) => (
        mutation.entityType === conflict.entityType
        && mutation.entityId === conflict.entityId
        && mutation.sequence !== conflict.mutationSequence
        && Number(mutation.sequence) > Number(conflict.mutationSequence)
        && mutation.status === "pending"
      ));
      if (followingMutation) {
        await this.advanceFollowingMutation(
          followingMutation,
          conflict.localEntity,
          conflict.serverEntity,
        );
      } else {
        await this.repository.applyRemoteRows(
          conflict.entityType,
          [conflict.serverEntity],
          { force: true },
        );
      }
      await this.local.resolveConflict(conflict.key, {
        resolution: "equivalent-server-echo",
        removeMutationSequence: conflict.mutationSequence,
      });
      resolved += 1;
    }
    return resolved;
  }

  async flushOutbox() {
    clearTimeout(this.timer);
    this.timer = null;
    this.scheduledAt = 0;
    const pending = await this.local.listOutbox({ status: "pending" });
    for (let index = 0; index < pending.length; index += 1) {
      let mutation = pending[index];
      if (!this.cloudTables.includes(mutation.entityType)) {
        // Keep newer local entities pending until the matching additive cloud
        // migration is explicitly enabled. Never discard or downgrade them.
        continue;
      }
      if (new Date(mutation.nextAttemptAt).getTime() > Date.now()) continue;
      let autoMerged = false;
      let completed = false;
      while (!completed) {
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
          const nextMutation = pending
            .slice(index + 1)
            .find((candidate) => (
              candidate.entityType === mutation.entityType
              && candidate.entityId === mutation.entityId
              && candidate.status === "pending"
            ));
          if (data?.status === "conflict") {
            const serverEntity = data.server_entity
              ? { ...data.server_entity, user_id: data.server_entity.user_id || this.accountId }
              : null;
            const serverRevision = Number(serverEntity?.revision ?? data.server_revision) || 0;
            if (serverEntity && semanticallyEqualEntities(mutation.payload, serverEntity)) {
              if (nextMutation) {
                await this.advanceFollowingMutation(nextMutation, mutation.payload, serverEntity);
              } else {
                await this.repository.applyRemoteRows(
                  mutation.entityType,
                  [serverEntity],
                  { force: true },
                );
              }
              await this.local.removeOutbox(mutation.sequence);
              completed = true;
              continue;
            }
            const merge = threeWayMerge(
              mutation.baseEntity,
              mutation.payload,
              serverEntity,
            );
            if (serverEntity && merge.canMerge && !autoMerged) {
              mutation = {
                ...mutation,
                payload: { ...merge.merged, revision: serverRevision },
                baseRevision: serverRevision,
                baseEntity: serverEntity,
                status: "pending",
                attempts: 0,
                nextAttemptAt: new Date().toISOString(),
              };
              pending[index] = mutation;
              await this.local.updateOutbox(mutation.sequence, {
                payload: mutation.payload,
                baseRevision: mutation.baseRevision,
                baseEntity: mutation.baseEntity,
                status: "pending",
                attempts: 0,
                nextAttemptAt: mutation.nextAttemptAt,
              });
              autoMerged = true;
              continue;
            }
            await this.local.putConflict({
              entityType: mutation.entityType,
              entityId: mutation.entityId,
              baseRevision: mutation.baseRevision,
              baseEntity: mutation.baseEntity,
              localEntity: mutation.payload,
              serverEntity,
              serverRevision,
              mutationSequence: mutation.sequence,
            });
            await this.local.updateOutbox(mutation.sequence, { status: "conflict" });
            completed = true;
            continue;
          }
          const responseEntity = data?.entity?.id
            ? { ...data.entity, user_id: data.entity.user_id || this.accountId }
            : null;
          const serverRevision = Number(responseEntity?.revision ?? data?.server_revision);
          if (Number.isFinite(serverRevision)) {
            if (nextMutation) {
              await this.advanceFollowingMutation(
                nextMutation,
                mutation.payload,
                responseEntity ?? { ...mutation.payload, revision: serverRevision },
              );
            } else if (responseEntity) {
              await this.repository.applyRemoteRows(
                mutation.entityType,
                [responseEntity],
                { force: true },
              );
            }
          }
          await this.local.removeOutbox(mutation.sequence);
          completed = true;
        } catch (error) {
          const attempts = Number(mutation.attempts || 0) + 1;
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
  }

  async advanceFollowingMutation(nextMutation, previousPayload, serverEntity) {
    const serverRevision = Number(serverEntity?.revision) || 0;
    const merge = threeWayMerge(previousPayload, nextMutation.payload, serverEntity);
    const payload = merge.canMerge
      ? { ...merge.merged, revision: serverRevision }
      : nextMutation.payload;
    nextMutation.baseRevision = serverRevision;
    nextMutation.baseEntity = serverEntity;
    nextMutation.payload = payload;
    await this.local.updateOutbox(nextMutation.sequence, {
      baseRevision: serverRevision,
      baseEntity: serverEntity,
      payload,
    });
  }

  async pullAll() {
    const pageSize = 500;
    const unresolved = typeof this.local?.listOutbox === "function"
      ? await this.local.listOutbox()
      : [];
    for (const table of this.cloudTables) {
      const protectedEntityIds = new Set(
        unresolved
          .filter((mutation) => mutation.entityType === table)
          .map((mutation) => mutation.entityId),
      );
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
        await this.repository.applyRemoteRows(table, rows, { protectedEntityIds });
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
      await this.repository.applyRemoteRows(
        conflict.entityType,
        [conflict.serverEntity],
        { force: true },
      );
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
    try {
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
      this.setRealtimeStatus("connecting");
      this.channel = channel.subscribe((status, error) => {
        if (this.channel !== channel) return;
        if (status === "SUBSCRIBED") {
          this.realtimeAttempts = 0;
          this.setRealtimeStatus("subscribed");
          this.schedule("realtime-subscribed", 0);
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          this.setRealtimeStatus("unavailable", error || status);
          this.schedule("realtime-fallback", 0);
          this.scheduleRealtimeReconnect();
        } else if (status === "CLOSED" && !this.stopped) {
          this.setRealtimeStatus("disconnected");
          this.schedule("realtime-fallback", 0);
          this.scheduleRealtimeReconnect();
        }
      });
    } catch (error) {
      this.channel = null;
      this.setRealtimeStatus("unavailable", error);
      this.schedule("realtime-fallback", 0);
      this.scheduleRealtimeReconnect();
    }
  }

  scheduleRealtimeReconnect() {
    if (this.stopped || !this.client || !this.isOnline()) return;
    clearTimeout(this.realtimeTimer);
    const delay = RETRY_DELAYS[Math.min(this.realtimeAttempts, RETRY_DELAYS.length - 1)];
    this.realtimeAttempts += 1;
    this.realtimeTimer = setTimeout(async () => {
      this.realtimeTimer = null;
      const existing = this.channel;
      this.channel = null;
      if (existing) {
        try {
          await this.client?.removeChannel?.(existing);
        } catch {
          // Realtime cleanup failure must not block database fallback sync.
        }
      }
      this.startRealtime();
    }, delay);
  }

  async restartRealtime() {
    if (this.stopped || !this.client || !this.isOnline()) return false;
    clearTimeout(this.realtimeTimer);
    this.realtimeTimer = null;
    const existing = this.channel;
    this.channel = null;
    if (existing) {
      try {
        await this.client.removeChannel?.(existing);
      } catch {
        // Database sync remains available even when channel cleanup fails.
      }
    }
    this.startRealtime();
    return true;
  }

  async stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    clearTimeout(this.realtimeTimer);
    this.timer = null;
    this.realtimeTimer = null;
    this.scheduledAt = 0;
    if (this.channel) await this.client?.removeChannel?.(this.channel);
    this.channel = null;
    await this.running?.catch?.(() => {});
    this.listeners.clear();
  }
}

export { cloudPayload, nextRetry };
