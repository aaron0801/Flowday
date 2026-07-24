import test from "node:test";
import assert from "node:assert/strict";
import {
  QUICK_PASTE_DRAFT_STAGE,
  quickPasteDraftStage,
  quickPasteLeaveCopy,
} from "../js/utils/drafts.js";

test("空白快速貼上不應啟動離開確認", () => {
  const stage = quickPasteDraftStage({ rawText: "  \n " });
  assert.equal(stage, QUICK_PASTE_DRAFT_STAGE.BLANK);
  assert.equal(quickPasteLeaveCopy(stage), null);
});

test("已輸入但未整理顯示貼上內容確認", () => {
  const stage = quickPasteDraftStage({ rawText: "作業" });
  assert.equal(stage, QUICK_PASTE_DRAFT_STAGE.INPUT);
  assert.equal(quickPasteLeaveCopy(stage).title, "要放棄貼上的內容嗎？");
});

test("已有解析結果時顯示整理結果確認", () => {
  const stage = quickPasteDraftStage({ rawText: "作業", parsed: { assignments: [] } });
  assert.equal(stage, QUICK_PASTE_DRAFT_STAGE.REVIEW);
  assert.equal(quickPasteLeaveCopy(stage).cancelLabel, "繼續確認");
});

test("建立後不再攔截離開", () => {
  const stage = quickPasteDraftStage({ rawText: "作業", parsed: {}, created: true });
  assert.equal(stage, QUICK_PASTE_DRAFT_STAGE.CREATED);
  assert.equal(quickPasteLeaveCopy(stage), null);
});
