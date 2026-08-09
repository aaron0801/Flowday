const TIMER_VERSION = 1;
const ALLOWED_MODES = new Set(["countdown", "countup"]);
const ALLOWED_STATUSES = new Set(["running", "paused"]);

function storageKey(accountId) {
  const safeAccount = String(accountId ?? "").replace(/[^a-z0-9-]/gi, "_").slice(0, 128);
  if (!safeAccount) throw new TypeError("Focus timer account is required");
  return `flowday.focus-timer.v${TIMER_VERSION}.${safeAccount}`;
}

function safeTimestamp(value) {
  const timestamp = Number(value);
  return Number.isFinite(timestamp) && timestamp >= 0 ? timestamp : 0;
}

function safeDuration(value) {
  const seconds = Math.round(Number(value));
  return Number.isFinite(seconds) && seconds > 0
    ? Math.min(24 * 60 * 60, seconds)
    : 0;
}

function normalizeState(value, accountId) {
  if (!value || typeof value !== "object") return null;
  if (value.version !== TIMER_VERSION || value.accountId !== accountId) return null;
  if (!ALLOWED_MODES.has(value.mode) || !ALLOWED_STATUSES.has(value.status)) return null;
  const thingId = String(value.thingId ?? "").trim();
  if (!thingId) return null;
  const durationSeconds = safeDuration(value.durationSeconds);
  if (value.mode === "countdown" && !durationSeconds) return null;
  return {
    version: TIMER_VERSION,
    accountId,
    thingId,
    itemBlockId: String(value.itemBlockId ?? "").trim() || null,
    mode: value.mode,
    durationSeconds,
    status: value.status,
    startedAt: value.status === "running" ? safeTimestamp(value.startedAt) : null,
    elapsedBefore: Math.max(0, Math.round(Number(value.elapsedBefore) || 0)),
    updatedAt: safeTimestamp(value.updatedAt),
  };
}

function elapsedSeconds(state, now) {
  const running = state.status === "running"
    ? Math.max(0, Math.floor((safeTimestamp(now) - state.startedAt) / 1000))
    : 0;
  return Math.max(0, state.elapsedBefore + running);
}

export function focusTimerSnapshot(state, now = Date.now()) {
  if (!state) return Object.freeze({ active: false });
  const elapsed = elapsedSeconds(state, now);
  const remaining = state.mode === "countdown"
    ? Math.max(0, state.durationSeconds - elapsed)
    : null;
  return Object.freeze({
    ...state,
    active: true,
    elapsedSeconds: elapsed,
    remainingSeconds: remaining,
    finished: state.mode === "countdown" && remaining === 0,
  });
}

export class FocusTimer {
  constructor({ accountId, storage = globalThis.localStorage, now = () => Date.now() } = {}) {
    this.accountId = String(accountId ?? "");
    this.storage = storage;
    this.now = now;
    this.key = storageKey(this.accountId);
  }

  read() {
    try {
      const serialized = this.storage?.getItem(this.key);
      return normalizeState(serialized ? JSON.parse(serialized) : null, this.accountId);
    } catch {
      return null;
    }
  }

  write(state) {
    this.storage?.setItem(this.key, JSON.stringify(state));
    return focusTimerSnapshot(state, this.now());
  }

  snapshot() {
    return focusTimerSnapshot(this.read(), this.now());
  }

  start({ thingId, itemBlockId = null, mode = "countdown", durationMinutes = 25 } = {}) {
    if (!String(thingId ?? "").trim()) throw new TypeError("Focus timer needs a Thing");
    if (!ALLOWED_MODES.has(mode)) throw new TypeError("Unsupported focus timer mode");
    const durationSeconds = mode === "countdown"
      ? safeDuration(Number(durationMinutes) * 60)
      : 0;
    if (mode === "countdown" && !durationSeconds) {
      throw new TypeError("Countdown duration must be greater than zero");
    }
    const now = this.now();
    return this.write({
      version: TIMER_VERSION,
      accountId: this.accountId,
      thingId: String(thingId).trim(),
      itemBlockId: String(itemBlockId ?? "").trim() || null,
      mode,
      durationSeconds,
      status: "running",
      startedAt: now,
      elapsedBefore: 0,
      updatedAt: now,
    });
  }

  pause() {
    const state = this.read();
    if (!state || state.status !== "running") return this.snapshot();
    const now = this.now();
    return this.write({
      ...state,
      status: "paused",
      startedAt: null,
      elapsedBefore: elapsedSeconds(state, now),
      updatedAt: now,
    });
  }

  resume() {
    const state = this.read();
    if (!state || state.status !== "paused") return this.snapshot();
    const now = this.now();
    return this.write({
      ...state,
      status: "running",
      startedAt: now,
      updatedAt: now,
    });
  }

  finish() {
    const result = this.completionResult();
    try {
      this.storage?.removeItem(this.key);
    } catch {
      // 計時結果仍回傳；暫存清除失敗不可吞掉已完成時間。
    }
    return result;
  }

  completionResult() {
    const snapshot = this.snapshot();
    return snapshot.active ? Object.freeze({
      thingId: snapshot.thingId,
      itemBlockId: snapshot.itemBlockId,
      elapsedSeconds: snapshot.elapsedSeconds,
      actualMinutes: Math.max(1, Math.ceil(snapshot.elapsedSeconds / 60)),
      finished: snapshot.finished,
    }) : null;
  }

  discard() {
    try {
      this.storage?.removeItem(this.key);
    } catch {
      // 暫存清除失敗時下一次仍可恢復，不會影響正式資料。
    }
  }
}

export function formatFocusTime(seconds) {
  const safe = Math.max(0, Math.floor(Number(seconds) || 0));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const remainder = safe % 60;
  return hours
    ? `${hours}:${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`
    : `${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`;
}
