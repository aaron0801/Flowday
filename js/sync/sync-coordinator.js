const FALLBACK_SYNC_INTERVAL_MS = 5 * 60 * 1000;

export class SyncCoordinator {
  constructor({
    syncEngine,
    windowTarget = globalThis.window,
    documentTarget = globalThis.document,
    intervalMs = FALLBACK_SYNC_INTERVAL_MS,
  } = {}) {
    if (!syncEngine) throw new TypeError("SyncEngine is required");
    this.sync = syncEngine;
    this.windowTarget = windowTarget;
    this.documentTarget = documentTarget;
    this.intervalMs = intervalMs;
    this.started = false;
    this.interval = null;
    this.handleOnline = () => {
      Promise.resolve(this.sync.restartRealtime?.()).catch(() => {
        // Realtime has its own degraded state; database sync still proceeds.
      });
      this.sync.schedule("online", 0);
    };
    this.handleOffline = () => this.sync.sync("offline");
    this.handleVisibility = () => {
      if (this.documentTarget?.visibilityState !== "visible") return;
      this.sync.schedule("foreground", 0);
    };
    this.handlePageShow = () => this.sync.schedule("page-show", 0);
  }

  start() {
    if (this.started) return false;
    this.started = true;
    this.windowTarget?.addEventListener?.("online", this.handleOnline);
    this.windowTarget?.addEventListener?.("offline", this.handleOffline);
    this.windowTarget?.addEventListener?.("pageshow", this.handlePageShow);
    this.documentTarget?.addEventListener?.("visibilitychange", this.handleVisibility);
    this.sync.startRealtime();
    // account runtime 已完成 session-restore sync 時，不在 bootstrap 再重複 pull/push。
    if (!this.sync.state?.().lastSuccessfulSync) {
      this.sync.schedule("coordinator-start", 0);
    }
    this.interval = globalThis.setInterval(() => {
      if (this.documentTarget?.visibilityState === "visible") {
        this.sync.schedule("fallback-interval", 0);
      }
    }, this.intervalMs);
    return true;
  }

  request(reason = "requested", delay = 0) {
    this.sync.schedule(reason, delay);
  }

  syncNow(reason = "manual") {
    return this.sync.sync(reason);
  }

  stop() {
    if (!this.started) return false;
    this.started = false;
    this.windowTarget?.removeEventListener?.("online", this.handleOnline);
    this.windowTarget?.removeEventListener?.("offline", this.handleOffline);
    this.windowTarget?.removeEventListener?.("pageshow", this.handlePageShow);
    this.documentTarget?.removeEventListener?.("visibilitychange", this.handleVisibility);
    globalThis.clearInterval(this.interval);
    this.interval = null;
    return true;
  }
}

export { FALLBACK_SYNC_INTERVAL_MS };
