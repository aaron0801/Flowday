const PROVIDERS = new Set([
  "file-info",
  "image",
  "google-drive",
  "icloud",
  "figma",
  "canva",
  "adobe-cloud",
  "other-url",
]);

const PROVIDER_LABELS = Object.freeze({
  "file-info": "檔案資訊",
  image: "圖片",
  "google-drive": "Google Drive",
  icloud: "iCloud",
  figma: "Figma",
  canva: "Canva",
  "adobe-cloud": "Adobe Cloud",
  "other-url": "其他網址",
});

function text(value, maximum) {
  return String(value ?? "").trim().replace(/\s+/g, " ").slice(0, maximum);
}

export function normalizeAttachmentUrl(value) {
  const candidate = String(value ?? "").trim();
  if (!candidate) return "";
  if (candidate.length > 2_048) throw new TypeError("附件網址不可超過 2048 字元");
  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new TypeError("附件網址格式不正確");
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new TypeError("附件網址只支援 HTTPS 或 HTTP");
  }
  if (parsed.username || parsed.password) {
    throw new TypeError("附件網址不可包含帳號或密碼");
  }
  return parsed.href;
}

export function inferAttachmentProvider(url, mediaType = "") {
  const type = String(mediaType ?? "").toLowerCase();
  if (type.startsWith("image/")) return "image";
  const value = String(url ?? "").toLowerCase();
  if (!value) return "file-info";
  if (/drive\.google\.com|docs\.google\.com/.test(value)) return "google-drive";
  if (/icloud\.com/.test(value)) return "icloud";
  if (/figma\.com/.test(value)) return "figma";
  if (/canva\.com/.test(value)) return "canva";
  if (/adobe\.com|creativecloud\.adobe\.com/.test(value)) return "adobe-cloud";
  return "other-url";
}

export function normalizeAssignmentAttachment(input = {}, { index = 0 } = {}) {
  const name = text(input.title ?? input.name, 240);
  if (!name) throw new TypeError(`第 ${index + 1} 個附件需要名稱`);
  const externalUrl = normalizeAttachmentUrl(input.externalUrl ?? input.external_url ?? input.url);
  const mediaType = text(input.mediaType ?? input.media_type, 120).toLowerCase();
  const requestedProvider = text(input.provider, 40);
  const provider = PROVIDERS.has(requestedProvider)
    ? requestedProvider
    : inferAttachmentProvider(externalUrl, mediaType);
  const rawSize = input.sizeBytes ?? input.size_bytes;
  const sizeBytes = rawSize === "" || rawSize == null
    ? null
    : Number(rawSize);
  if (sizeBytes !== null && (!Number.isSafeInteger(sizeBytes) || sizeBytes < 0)) {
    throw new TypeError(`「${name}」的檔案大小資訊無效`);
  }
  return Object.freeze({
    id: text(input.id, 128) || undefined,
    title: name,
    name,
    kind: "attachment",
    provider,
    providerLabel: PROVIDER_LABELS[provider],
    externalUrl,
    url: externalUrl,
    mediaType,
    sizeBytes,
    order: Math.max(0, Number(input.order ?? input.sort_order ?? index) || 0),
  });
}

export function normalizeAssignmentAttachments(values = []) {
  if (!Array.isArray(values)) return Object.freeze([]);
  const seen = new Set();
  return Object.freeze(values.slice(0, 40).flatMap((item, index) => {
    const normalized = normalizeAssignmentAttachment(item, { index });
    const fingerprint = [
      normalized.name.toLocaleLowerCase("zh-Hant"),
      normalized.externalUrl.toLocaleLowerCase("en"),
    ].join("\u0000");
    if (seen.has(fingerprint)) return [];
    seen.add(fingerprint);
    return [{ ...normalized, order: index }];
  }));
}

export function attachmentDisplayMeta(attachment = {}) {
  const normalized = normalizeAssignmentAttachment(attachment);
  const details = [normalized.providerLabel];
  if (normalized.mediaType) details.push(normalized.mediaType);
  if (normalized.sizeBytes !== null) {
    const formatter = new Intl.NumberFormat("zh-TW", {
      style: "unit",
      unit: normalized.sizeBytes >= 1_048_576 ? "megabyte" : "kilobyte",
      unitDisplay: "short",
      maximumFractionDigits: 1,
    });
    const divisor = normalized.sizeBytes >= 1_048_576 ? 1_048_576 : 1_024;
    details.push(formatter.format(normalized.sizeBytes / divisor));
  }
  return details.join("・");
}

export const attachmentProviders = Object.freeze(
  [...PROVIDERS].map((value) => Object.freeze({ value, label: PROVIDER_LABELS[value] })),
);
