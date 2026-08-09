const INBOX_FIRST_INTENTS = new Set(["course-notice", "school-notice", "unknown"]);

/**
 * 非明確作業內容一律先保留到收件匣；強制建立只能由另一條明確確認流程觸發。
 */
export function quickPasteNeedsInbox(parsed) {
  const type = parsed?.intent?.type ?? "unknown";
  return INBOX_FIRST_INTENTS.has(type) || parsed?.shouldCreate === false;
}

export function quickPasteSummaryHeading(parsed, assignmentCount = 0) {
  const count = Math.max(1, Number(assignmentCount) || 0);
  if (quickPasteNeedsInbox(parsed)) {
    return count > 1 ? `已整理 ${count} 份候選內容` : "已整理 1 份候選內容";
  }
  return count > 1 ? `看起來包含 ${count} 份作業` : "找到 1 份作業";
}
