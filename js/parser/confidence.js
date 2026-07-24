const SCORE = { high: 3, medium: 2, low: 1 };

export function calculateConfidence(assignment) {
  const critical = [assignment.title, assignment.courseCandidate, assignment.dueDate];
  const values = [
    ...critical,
    ...assignment.tasks,
    ...assignment.deliverables,
    ...assignment.requirements,
    ...assignment.gradingCriteria,
  ].filter(Boolean);
  if (!values.length) return "low";
  const average = values.reduce((sum, item) => sum + (SCORE[item.confidence] ?? 1), 0) / values.length;
  if (critical.some((item) => !item?.value || item.confidence === "low")) return "low";
  if (average >= 2.65 && !assignment.warnings.some((warning) => warning.severity === "warning")) return "high";
  return "medium";
}

export function confidenceLabel(value) {
  if (value === "high") return "已辨識";
  if (value === "medium") return "建議確認";
  return "無法判斷";
}
