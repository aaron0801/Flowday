import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  courseResourceSummary,
  normalizeCourseResourceLinks,
  normalizeCourseResourceUrl,
} from "../js/courses/course-resources.js";
import { courseToCloud, repositoryToStateInput } from "../js/data/mappers.js";

const ACCOUNT_ID = "11111111-1111-4111-8111-111111111111";
const COURSE_ID = "22222222-2222-4222-8222-222222222222";

test("課程常用連結只接受無憑證的 HTTP／HTTPS 網址", () => {
  assert.equal(normalizeCourseResourceUrl("javascript:alert(1)"), "");
  assert.equal(normalizeCourseResourceUrl("https://user:secret@example.edu/course"), "");
  assert.equal(
    normalizeCourseResourceUrl("https://moodle.example.edu/course"),
    "https://moodle.example.edu/course",
  );
});

test("課程常用連結保留類型、穩定 id 並移除完全重複項目", () => {
  const links = normalizeCourseResourceLinks([
    { kind: "cloud", label: "共用雲端", url: "https://drive.example.edu/folder" },
    { kind: "cloud", label: "共用雲端", url: "https://drive.example.edu/folder" },
    { kind: "meeting", label: "線上會議", url: "https://meet.example.edu/room" },
  ]);
  const repeated = normalizeCourseResourceLinks(links);
  assert.equal(links.length, 2);
  assert.equal(links[0].kind, "cloud");
  assert.equal(repeated[0].id, links[0].id);
});

test("課程 mapper 往返保留教室、平台、常用連結與備註", () => {
  const cloud = courseToCloud({
    id: COURSE_ID,
    name: "資訊設計",
    teacher: "王老師",
    color: "blue",
    room: "T0101",
    platformName: "Moodle",
    platformUrl: "https://moodle.example.edu/course",
    commonLinks: [{ kind: "meeting", label: "線上會議", url: "https://meet.example.edu/room" }],
    notes: "每週攜帶筆電",
  }, ACCOUNT_ID);
  const hydrated = repositoryToStateInput({ courses: [cloud] }).courses[0];
  assert.equal(hydrated.room, "T0101");
  assert.equal(hydrated.platformName, "Moodle");
  assert.equal(hydrated.commonLinks[0].kind, "meeting");
  assert.equal(hydrated.notes, "每週攜帶筆電");
});

test("課程資源摘要將主要平台與其他連結集中且不重複", () => {
  const summary = courseResourceSummary({
    id: COURSE_ID,
    platformName: "Moodle",
    platformUrl: "https://moodle.example.edu/course",
    commonLinks: [
      { kind: "platform", label: "Moodle", url: "https://moodle.example.edu/course" },
      { kind: "cloud", label: "共用雲端", url: "https://drive.example.edu/folder" },
    ],
  });
  assert.equal(summary.links.length, 2);
  assert.equal(summary.links[0].label, "Moodle");
});

test("課程表單與詳情使用安全連結、可操作編輯入口及 44px 控制", async () => {
  const [form, detail, css] = await Promise.all([
    readFile(new URL("../js/modals/course-form.js", import.meta.url), "utf8"),
    readFile(new URL("../js/views/course-detail.js", import.meta.url), "utf8"),
    readFile(new URL("../css/pages.css", import.meta.url), "utf8"),
  ]);
  assert.match(form, /data-course-link-add/);
  assert.match(form, /normalizeCourseResourceUrl/);
  assert.match(detail, /data-action="edit-course-resources"/);
  assert.match(detail, /safeExternalUrl/);
  assert.match(detail, /課程平台、共用雲端與線上會議/);
  assert.match(css, /course-link-editor-row/);
  assert.match(css, /var\(--touch-target\)/);
});
