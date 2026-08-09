import { buildReviewModel } from "./review-model.js";

function normalizedText(value) {
  return String(value ?? "").normalize("NFKC").toLocaleLowerCase("zh-Hant");
}

function matchingAlias(source, aliases, courses) {
  const text = normalizedText(source);
  return [...(aliases ?? [])]
    .sort((left, right) => String(right.alias ?? "").length - String(left.alias ?? "").length)
    .flatMap((entry) => {
      const alias = String(entry?.alias ?? "").trim();
      const course = courses.find((item) => item.id === entry?.courseId);
      const sourceStart = text.indexOf(normalizedText(alias));
      return alias && course && sourceStart >= 0 ? [{ alias, course, sourceStart }] : [];
    })[0] ?? null;
}

function personalRuleWarnings(source, rules) {
  const text = normalizedText(source);
  return (rules ?? []).flatMap((rule, index) => {
    const trigger = String(rule?.trigger ?? "").trim();
    const instruction = String(rule?.instruction ?? "").trim();
    if (!trigger || !instruction || !text.includes(normalizedText(trigger))) return [];
    return [{
      code: `personal-rule-${index + 1}`,
      message: `你的確認提醒：${instruction}`,
      severity: "notice",
      sourceText: trigger,
    }];
  });
}

/**
 * Parser 核心維持純規則管線；本適配器只套用使用者明確設定的課程別名與確認提示。
 * 個人規則永遠不直接改寫步驟／交付物，也不會略過確認頁。
 */
export function applyParserPersonalization(parsed, source, {
  courses = [],
  courseAliases = [],
  parserPersonalRules = [],
} = {}) {
  const result = structuredClone(parsed);
  const aliasMatch = matchingAlias(source, courseAliases, courses);
  const ruleWarnings = personalRuleWarnings(source, parserPersonalRules);

  if (aliasMatch) {
    for (const assignment of result.assignments ?? []) {
      const candidate = assignment.courseCandidate ?? {};
      if (candidate.value && candidate.value !== aliasMatch.course.id) continue;
      assignment.courseCandidate = {
        ...candidate,
        value: aliasMatch.course.id,
        normalizedValue: aliasMatch.course.id,
        label: aliasMatch.course.name,
        sourceText: aliasMatch.alias,
        sourceStart: aliasMatch.sourceStart,
        sourceEnd: aliasMatch.sourceStart + aliasMatch.alias.length,
        confidence: "high",
        needsConfirmation: false,
        candidates: [{ id: aliasMatch.course.id, name: aliasMatch.course.name }],
        inferred: false,
      };
      assignment.warnings = (assignment.warnings ?? []).filter((warning) =>
        !["missing-course", "course-needs-selection"].includes(warning.code));
    }
  }

  if (ruleWarnings.length) {
    result.warnings = [...(result.warnings ?? []), ...ruleWarnings];
    for (const assignment of result.assignments ?? []) {
      assignment.warnings = [...(assignment.warnings ?? []), ...ruleWarnings];
    }
  }
  result.reviewModel = buildReviewModel(result);
  return result;
}

export function parserPreferenceMatches(source, preferences = {}, courses = []) {
  return {
    courseAlias: matchingAlias(source, preferences.courseAliases ?? [], courses),
    rules: personalRuleWarnings(source, preferences.parserPersonalRules ?? []),
  };
}
