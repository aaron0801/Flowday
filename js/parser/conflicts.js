export function resolveConflicts(assignment) {
  const warnings = [...assignment.warnings];
  const taskValues = new Set(assignment.tasks.map((item) => item.normalizedValue));
  const deliverableValues = new Set(assignment.deliverables.map((item) => item.normalizedValue));
  const overlap = [...taskValues].filter((value) => deliverableValues.has(value));
  if (overlap.length) {
    warnings.push({
      code: "category-overlap",
      message: "部分內容同時像製作步驟與交付項目，請確認分類。",
      severity: "warning",
      values: overlap,
    });
    assignment.tasks = assignment.tasks.map((item) => ({
      ...item,
      needsConfirmation: item.needsConfirmation || overlap.includes(item.normalizedValue),
    }));
    assignment.deliverables = assignment.deliverables.map((item) => ({
      ...item,
      needsConfirmation: item.needsConfirmation || overlap.includes(item.normalizedValue),
    }));
  }
  return { ...assignment, warnings };
}
