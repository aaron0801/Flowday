function normalizeFingerprintText(value) {
  return String(value ?? "")
    .normalize("NFKC")
    .toLocaleLowerCase("zh-Hant")
    .replace(/\s+/g, "")
    .replace(/[，。；：、,.!?！？（）()]/g, "");
}

function fnv1a(value) {
  let hash = 0x811c9dc5;
  for (const character of String(value)) {
    hash ^= character.codePointAt(0);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

export function schoolEventFingerprint(event = {}) {
  const audience = [...new Set(event.audience ?? [])].sort().join(",");
  const signature = [
    event.schoolId,
    event.academicYear,
    normalizeFingerprintText(event.title),
    event.startDate,
    event.endDate,
    audience,
  ].join("|");
  return `scf-${fnv1a(signature)}`;
}

export function sourceTextFingerprint({
  sourceRevision = "",
  sourcePage = "",
  sourcePosition = "",
  sourceText = "",
} = {}) {
  return `src-${fnv1a([
    sourceRevision,
    sourcePage,
    sourcePosition,
    normalizeFingerprintText(sourceText),
  ].join("|"))}`;
}

export function normalizeSchoolEventTitle(value) {
  return String(value ?? "")
    .normalize("NFKC")
    .replace(/\s+/g, " ")
    .trim();
}
