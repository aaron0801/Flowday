const INTENT_RULES = Object.freeze([
  ["cancel", /(?:取消(?:作業|報告|繳交)|作業取消|不用(?:再)?做|不必繳交|作廢)/],
  ["postpone", /(?:延期|延後|順延|改到|改成|截止(?:日|時間)?調整|新的?截止)/],
  ["update", /(?:補充(?:要求|說明)|更正|修正公告|新增要求|更新內容|已上傳.*不用重傳)/],
  ["school-notice", /(?:校務公告|註冊繳費|選課抽籤|加退選|休學申請|學校公告)/],
  ["course-notice", /(?:停課|調課|換教室|上課地點|課程通知|本週不上課)/],
]);

const ASSIGNMENT_CUES = /(?:作業|報告|簡報|模型|海報|展板|心得|作品|影片|音檔|繳交|上傳|截止|完成)/;

export function detectAnnouncementIntent(text) {
  const value = String(text ?? "").trim();
  if (!value) {
    return {
      type: "unknown",
      confidence: "low",
      evidence: "",
      needsConfirmation: true,
    };
  }
  for (const [type, pattern] of INTENT_RULES) {
    const match = value.match(pattern);
    if (!match) continue;
    return {
      type,
      confidence: ["cancel", "postpone"].includes(type) ? "high" : "medium",
      evidence: match[0],
      needsConfirmation: type !== "cancel" && type !== "postpone",
    };
  }
  if (ASSIGNMENT_CUES.test(value)) {
    return {
      type: "create",
      confidence: "high",
      evidence: value.match(ASSIGNMENT_CUES)?.[0] ?? "",
      needsConfirmation: false,
    };
  }
  return {
    type: "unknown",
    confidence: "low",
    evidence: "",
    needsConfirmation: true,
  };
}

function comparable(value) {
  return String(value ?? "")
    .toLocaleLowerCase("zh-Hant")
    .replace(/(?:作業|通知|公告|更新|補充|延期|取消)/g, "")
    .replace(/[^\p{L}\p{N}]/gu, "");
}

export function matchExistingAssignments(parsedAssignments = [], existingAssignments = []) {
  const candidates = [];
  for (const existing of existingAssignments) {
    for (const parsed of parsedAssignments) {
      const parsedTitle = comparable(parsed.title?.value);
      const existingTitle = comparable(existing.title);
      const titleOverlap = parsedTitle && existingTitle
        ? Math.min(parsedTitle.length, existingTitle.length)
          / Math.max(parsedTitle.length, existingTitle.length)
        : 0;
      const titleMatch = parsedTitle.includes(existingTitle) || existingTitle.includes(parsedTitle);
      const courseMatch = Boolean(
        parsed.courseCandidate?.value
        && existing.courseId
        && parsed.courseCandidate.value === existing.courseId,
      );
      const score = (titleMatch ? 70 : Math.round(titleOverlap * 40)) + (courseMatch ? 30 : 0);
      if (score < 35) continue;
      candidates.push({
        assignmentId: existing.id,
        title: existing.title,
        courseId: existing.courseId,
        score: Math.min(score, 100),
        confidence: score >= 80 ? "high" : "medium",
      });
    }
  }
  return candidates
    .sort((a, b) => b.score - a.score || a.title.localeCompare(b.title, "zh-Hant"))
    .filter((candidate, index, rows) =>
      rows.findIndex((item) => item.assignmentId === candidate.assignmentId) === index)
    .slice(0, 5);
}

export function isNegatedInstruction(value) {
  return /(?:不用|不必|無需|不要|免|已上傳.*不用重傳|不用再傳)/.test(String(value ?? ""));
}
