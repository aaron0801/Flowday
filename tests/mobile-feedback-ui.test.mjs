import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const root = new URL("../", import.meta.url);

test("320px 大字體 Toast 保留完整訊息與不換行操作", async () => {
  const css = await readFile(new URL("css/components.css", root), "utf8");
  assert.match(css, /\.toast\s*>\s*span\s*\{[\s\S]*?min-width:\s*0/);
  assert.match(css, /\.toast button\s*\{[\s\S]*?flex:\s*0 0 auto/);
  assert.match(css, /\.toast button\s*\{[\s\S]*?white-space:\s*nowrap/);
  assert.doesNotMatch(css, /\.toast[\s\S]{0,160}overflow-x:\s*hidden/);
});
