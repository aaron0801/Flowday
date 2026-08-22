const SYNC_LABELS = Object.freeze({
  idle: "等待同步",
  "waiting-sync": "等待雲端支援",
  syncing: "同步中",
  synced: "已同步",
  offline: "離線",
  failed: "同步失敗",
  conflict: "發生衝突",
  "cloud-unavailable": "雲端暫時無法使用",
});

const REALTIME_LABELS = Object.freeze({
  subscribed: "已連線",
  connecting: "連線中",
  unavailable: "暫時中斷",
  disconnected: "等待重新連線",
  disabled: "未啟用",
  idle: "準備中",
});

export function syncStatusLabel(status) {
  return SYNC_LABELS[status] ?? "等待同步";
}

export function networkStatusLabel(status) {
  return status === "offline" ? "離線" : "已連線";
}

export function databaseStatusLabel(status) {
  if (status === "unavailable") return "暫時無法連線";
  if (status === "available") return "可使用";
  return "檢查中";
}

export function realtimeStatusLabel(status) {
  return REALTIME_LABELS[status] ?? "準備中";
}

export function realtimeStatusMessage(status) {
  if (["unavailable", "disconnected"].includes(status)) {
    return "即時更新暫時無法連線；資料仍安全保存在此裝置，一般同步會繼續運作。";
  }
  if (status === "disabled") return "即時更新未啟用；本機資料與一般同步仍可使用。";
  return "其他裝置的變更可更快出現在這裡。";
}
