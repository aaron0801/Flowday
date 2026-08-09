const COURSE_LINK_KINDS = Object.freeze([
  "platform",
  "cloud",
  "meeting",
  "reference",
  "other",
]);

const COURSE_LINK_KIND_LABELS = Object.freeze({
  platform: "課程平台",
  cloud: "共用雲端",
  meeting: "線上會議",
  reference: "參考資料",
  other: "其他連結",
});

function text(value, maximum = 160) {
  return String(value ?? "").trim().replace(/\s+/g, " ").slice(0, maximum);
}

function stableLinkId(url, label) {
  const source = `${url}|${label}`;
  let hash = 2166136261;
  for (let index = 0; index < source.length; index += 1) {
    hash ^= source.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `course-link-${(hash >>> 0).toString(16).padStart(8, "0")}`;
}

export function normalizeCourseResourceUrl(value) {
  const candidate = text(value, 2048);
  if (!candidate) return "";
  try {
    const url = new URL(candidate);
    if (!["http:", "https:"].includes(url.protocol)) return "";
    if (url.username || url.password) return "";
    return url.href;
  } catch {
    return "";
  }
}

export function courseLinkKindLabel(kind) {
  return COURSE_LINK_KIND_LABELS[kind] ?? COURSE_LINK_KIND_LABELS.other;
}

export function normalizeCourseResourceLinks(links = [], { maximum = 12 } = {}) {
  const normalized = [];
  const seen = new Set();
  for (const input of Array.isArray(links) ? links : []) {
    const url = normalizeCourseResourceUrl(input?.url);
    if (!url) continue;
    const kind = COURSE_LINK_KINDS.includes(input?.kind) ? input.kind : "other";
    const label = text(input?.label, 80) || courseLinkKindLabel(kind);
    const signature = `${url.toLocaleLowerCase()}|${label.toLocaleLowerCase()}`;
    if (seen.has(signature)) continue;
    seen.add(signature);
    normalized.push(Object.freeze({
      id: text(input?.id, 120) || stableLinkId(url, label),
      kind,
      label,
      url,
    }));
    if (normalized.length >= maximum) break;
  }
  return Object.freeze(normalized);
}

export function courseResourceSummary(course = {}) {
  const links = normalizeCourseResourceLinks(course.commonLinks);
  const platformUrl = normalizeCourseResourceUrl(course.platformUrl);
  const resources = platformUrl
    ? [{
        id: `course-platform-${course.id ?? "unknown"}`,
        kind: "platform",
        label: text(course.platformName, 80) || "課程平台",
        url: platformUrl,
      }, ...links]
    : links;
  return Object.freeze({
    links: normalizeCourseResourceLinks(resources),
    notes: String(course.notes ?? "").trim().slice(0, 5000),
    room: text(course.room, 120),
  });
}
