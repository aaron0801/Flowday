function comparable(value) {
  return String(value ?? "")
    .toLocaleLowerCase("zh-Hant")
    .replace(/(?:製作|完成|進行|作品|檔案|檔)$/g, "")
    .replace(/\s+/g, "");
}

export function deduplicateResults(items) {
  const unique = [];
  for (const item of items) {
    const key = comparable(item.normalizedValue);
    const existing = unique.find((candidate) => comparable(candidate.normalizedValue) === key);
    if (!existing) {
      unique.push({ ...item, sourceTexts: [item.sourceText].filter(Boolean) });
      continue;
    }
    existing.sourceTexts = [...new Set([...existing.sourceTexts, item.sourceText].filter(Boolean))];
    existing.sourceText = existing.sourceTexts.join("\n");
    existing.sourceStart = Math.min(
      ...[existing.sourceStart, item.sourceStart].filter((value) => value >= 0),
    );
    existing.sourceEnd = Math.max(existing.sourceEnd, item.sourceEnd);
    if (existing.confidence === "low" && item.confidence !== "low") {
      existing.confidence = item.confidence;
    }
    existing.needsConfirmation = existing.needsConfirmation || item.needsConfirmation;
  }
  return unique;
}
