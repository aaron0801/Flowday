export function resolveConflicts(assignment) {
  const warnings = [...assignment.warnings];
  const sourceOverlaps = (left, right) => (
    Number.isInteger(left?.sourceStart)
    && Number.isInteger(left?.sourceEnd)
    && Number.isInteger(right?.sourceStart)
    && Number.isInteger(right?.sourceEnd)
    && left.sourceStart < right.sourceEnd
    && right.sourceStart < left.sourceEnd
  );
  const notes = assignment.notes ?? [];
  assignment.tasks = assignment.tasks.filter((task) => !notes.some((note) => (
    sourceOverlaps(task, note)
    && note.normalizedValue.includes(task.normalizedValue)
  )));
  assignment.requirements = assignment.requirements.filter((requirement) => !notes.some((note) => (
    sourceOverlaps(requirement, note)
    && note.normalizedValue === requirement.normalizedValue
  )));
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
