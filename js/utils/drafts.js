export const QUICK_PASTE_DRAFT_STAGE = Object.freeze({
  BLANK: "blank",
  INPUT: "input",
  REVIEW: "review",
  CREATED: "created",
});

export function quickPasteDraftStage({
  rawText = "",
  parsed = null,
  reviewModified = false,
  created = false,
} = {}) {
  if (created) return QUICK_PASTE_DRAFT_STAGE.CREATED;
  if (parsed || reviewModified) return QUICK_PASTE_DRAFT_STAGE.REVIEW;
  if (String(rawText).trim()) return QUICK_PASTE_DRAFT_STAGE.INPUT;
  return QUICK_PASTE_DRAFT_STAGE.BLANK;
}

export function quickPasteLeaveCopy(stage) {
  if (stage === QUICK_PASTE_DRAFT_STAGE.INPUT) {
    return {
      title: "要放棄貼上的內容嗎？",
      message: "貼上的原文尚未建立作業。",
      confirmLabel: "放棄並離開",
      cancelLabel: "繼續編輯",
    };
  }
  if (stage === QUICK_PASTE_DRAFT_STAGE.REVIEW) {
    return {
      title: "要放棄整理結果嗎？",
      message: "已整理但尚未建立的作業內容不會保留。",
      confirmLabel: "放棄並離開",
      cancelLabel: "繼續確認",
    };
  }
  return null;
}
