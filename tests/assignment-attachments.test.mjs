import test from "node:test";
import assert from "node:assert/strict";

import {
  attachmentDisplayMeta,
  inferAttachmentProvider,
  normalizeAssignmentAttachments,
  normalizeAttachmentUrl,
} from "../js/assignments/attachment-domain.js";

test("附件只接受安全 HTTP(S) 網址且拒絕內嵌帳密與 script protocol", () => {
  assert.equal(normalizeAttachmentUrl("https://www.figma.com/file/demo"), "https://www.figma.com/file/demo");
  assert.throws(() => normalizeAttachmentUrl("javascript:alert(1)"), /HTTPS 或 HTTP/);
  assert.throws(() => normalizeAttachmentUrl("https://user:secret@example.com/file"), /帳號或密碼/);
});

test("附件可辨識常用服務並允許只有檔案資訊而不假裝已上傳", () => {
  assert.equal(inferAttachmentProvider("https://drive.google.com/file/d/1"), "google-drive");
  assert.equal(inferAttachmentProvider("", "image/png"), "image");
  const [file] = normalizeAssignmentAttachments([{ title: "final.pdf", mediaType: "application/pdf" }]);
  assert.equal(file.provider, "file-info");
  assert.equal(file.externalUrl, "");
  assert.match(attachmentDisplayMeta(file), /檔案資訊/);
});

test("附件依名稱與網址去重、保留穩定 id 並限制無效大小", () => {
  const id = "11111111-1111-4111-8111-111111111111";
  const items = normalizeAssignmentAttachments([
    { id, title: "共用檔", url: "https://example.com/file", sizeBytes: 2048 },
    { title: "共用檔", externalUrl: "https://example.com/file" },
  ]);
  assert.equal(items.length, 1);
  assert.equal(items[0].id, id);
  assert.equal(items[0].sizeBytes, 2048);
  assert.throws(() => normalizeAssignmentAttachments([{ title: "壞檔", sizeBytes: -1 }]), /大小資訊無效/);
});
