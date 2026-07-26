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
