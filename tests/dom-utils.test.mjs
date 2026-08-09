import assert from "node:assert/strict";
import test from "node:test";
import { safeExternalUrl } from "../js/utils/dom.js";

test("safeExternalUrl 不會把空值或相對路徑轉成 flowday.local 網路請求", () => {
  for (const value of [undefined, null, "", "   ", "/avatar.png", "avatar.png"]) {
    assert.equal(safeExternalUrl(value), "");
  }
  assert.equal(safeExternalUrl("https://example.com/avatar.png"), "https://example.com/avatar.png");
  assert.equal(safeExternalUrl("javascript:alert(1)"), "");
});
