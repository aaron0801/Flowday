const INTENT_RULES = Object.freeze([
  // 「舊日期作廢」是延期公告的一部分，不等於整份作業取消。
  // 因此必須先辨識延期，並將 cancel 的「作廢」限定在作業語境。
  ["postpone", /(?:延期|延後|順延|延至|改到|改成|改為|更正為|截止(?:日|時間)?調整|新的?截止)/],
  ["cancel", /(?:取消(?:作業|報告|繳交)|作業取消|不用(?:再)?做|不必繳交|(?:作業|報告|繳交|任務).{0,8}作廢|作廢(?:這份|本次)?(?:作業|報告|繳交))/],
  ["update", /(?:補充(?:要求|說明)|更正|修正公告|新增要求|更新內容|已上傳.*不用重傳)/],
  ["reminder", /^(?:提醒我|別忘(?:了)?|記得(?:要|在)|記得(?:帶|拿|攜帶|準備|購買|去|到))(?:[：:\s]|(?=[\p{L}\p{N}])|$)/u],
  ["school-notice", /(?:校務(?:公告|通知)|註冊繳費|選課(?:抽籤|服務)|加退選|休學申請|學校公告|教務處)/],
  ["course-notice", /(?:停課|調課|換教室|上課地點|課程通知|本週不上課)/],
]);

const ASSIGNMENT_CUES = /(?:作業|報告|簡報|模型|海報|展板|心得|作品|影片|音檔|繳交|上傳|截止|完成|期中考|期末考|小考|考試|測驗|\bHW\s*#?\d*\b|\bDue\b|\bUpload\b)/i;
const DATE_LED_SUBMISSION = /(?:今天|明天|後天|大後天|本週|這週|下週|下下週|月底|星期|週[一二三四五六日天]|\d{1,4}\s*[年/-]\s*\d{1,2}).{0,20}(?:交|繳交|上傳)/;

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
  if (ASSIGNMENT_CUES.test(value) || DATE_LED_SUBMISSION.test(value)) {
    return {
      type: "create",
      confidence: "high",
      evidence: value.match(ASSIGNMENT_CUES)?.[0]
        ?? value.match(DATE_LED_SUBMISSION)?.[0]
        ?? "",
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

function titleSimilarity(left, right) {
  if (!left || !right) return 0;
  const grams = (value) => {
    if (value.length < 2) return new Set([value]);
    return new Set(Array.from({ length: value.length - 1 }, (_, index) =>
      value.slice(index, index + 2)));
  };
  const leftGrams = grams(left);
  const rightGrams = grams(right);
  let shared = 0;
  for (const gram of leftGrams) {
    if (rightGrams.has(gram)) shared += 1;
  }
  return (2 * shared) / (leftGrams.size + rightGrams.size);
}

export function matchExistingAssignments(parsedAssignments = [], existingAssignments = []) {
  const candidates = [];
  for (const existing of existingAssignments) {
    for (const parsed of parsedAssignments) {
      const parsedTitle = comparable(parsed.title?.value);
      const existingTitle = comparable(existing.title);
      const titleOverlap = titleSimilarity(parsedTitle, existingTitle);
      const titleMatch = Boolean(
        parsedTitle
        && existingTitle
        && (parsedTitle.includes(existingTitle) || existingTitle.includes(parsedTitle)),
      );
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
