export function buildWarnings(assignment, { multiple = false, truncated = false } = {}) {
  const warnings = [...assignment.warnings];
  const add = (code, message, severity = "warning") => {
    if (!warnings.some((warning) => warning.code === code)) warnings.push({ code, message, severity });
  };
  if (!assignment.title.value) add("missing-title", "沒有找到清楚的作業名稱。");
  else if (assignment.title.value.length > 20) add("long-title", "作業名稱較長，建議確認。", "notice");
  if (!assignment.courseCandidate.value) add("missing-course", "沒有找到課程，請自行選擇。");
  if (!assignment.dueDate.value) add("missing-due-date", "沒有找到截止日期。");
  if (!assignment.deliverables.length) add("unclear-deliverables", "沒有辨識到明確交付項目。", "notice");
  if (assignment.unknown.length) add("unknown-content", "有內容無法可靠分類，請確認。");
  if (multiple) add("multiple-assignments", "內容可能包含多份作業。");
  if (truncated) add("source-truncated", "內容超過 5000 字，已只整理前 5000 字。");
  return warnings;
}

export function buildReviewModel(result) {
  const assignmentCount = result.assignments.length;
  return {
    assignmentCount,
    multipleAssignments: assignmentCount > 1,
    summary: result.assignments.map((assignment) => ({
      id: assignment.id,
      title: assignment.title.value,
      dueDate: assignment.dueDate.value,
      counts: {
        tasks: assignment.tasks.length,
        deliverables: assignment.deliverables.length,
        requirements: assignment.requirements.length,
        gradingCriteria: assignment.gradingCriteria.length,
        notes: assignment.notes.length,
        unknown: assignment.unknown.length,
      },
      needsConfirmationCount: [
        assignment.title,
        assignment.courseCandidate,
        assignment.dueDate,
        assignment.dueTime,
        ...assignment.tasks,
        ...assignment.deliverables,
        ...assignment.requirements,
        ...assignment.gradingCriteria,
        ...assignment.notes,
        ...assignment.unknown,
      ].filter((item) => item.needsConfirmation).length,
      warnings: assignment.warnings,
      confidence: assignment.confidence,
    })),
  };
}
