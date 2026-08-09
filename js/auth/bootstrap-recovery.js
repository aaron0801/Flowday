const RECOVERY_ERROR = Object.freeze({
  title: "Flowday 無法完成啟動",
  message: "本機資料沒有被刪除，問題也已記錄。請重新嘗試；若這台裝置已有完整資料，也可以離線進入。",
  code: "bootstrap-failed",
});

export function completeCachedAccounts(accounts = []) {
  if (!Array.isArray(accounts)) return [];
  return accounts.filter((account) =>
    account
    && typeof account.id === "string"
    && account.id.trim()
    && account.hasCompleteCache === true,
  );
}

export function bootstrapRecoveryAuthState({ offlineAvailable = false } = {}) {
  return {
    status: offlineAvailable ? "offline-available" : "error",
    offlineEligible: offlineAvailable,
    error: { ...RECOVERY_ERROR },
  };
}

export function bootstrapRecoveryPrimaryLabel(config = {}) {
  return config.supabase?.enabled
    ? "重新嘗試 Google 登入"
    : "重新嘗試啟動";
}

export function createBootstrapRecoveryLock() {
  let pending = false;
  return {
    get pending() {
      return pending;
    },
    async run(operation) {
      if (pending) return { ok: false, reason: "already-running" };
      pending = true;
      try {
        return { ok: true, value: await operation() };
      } catch (error) {
        return { ok: false, reason: "failed", error };
      } finally {
        pending = false;
      }
    },
  };
}
