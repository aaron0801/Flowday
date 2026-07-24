const ENUM_SEPARATOR = /\s*(?:、|,|，|以及|還有|與|和|並(?:且)?(?:於)?)\s*/;
const SHARED_NOUNS = ["照片", "圖", "檔案", "檔", "模型", "簡報", "報告"];

function stripLead(value) {
  return value
    .replace(/^(?:需|要|請)?(?:繳交|交件|附上|提供|包含|上傳)\s*/, "")
    .replace(/^(?:請)?(?:先|首先|優先)?(?:完成|製作)?\s*/, "")
    .trim();
}

export function expandEnumerations(value) {
  const cleaned = stripLead(String(value ?? ""))
    .replace(/[。；;]+$/g, "")
    .trim();
  if (!cleaned) return [];

  const parts = cleaned.split(ENUM_SEPARATOR).map(stripLead).filter(Boolean);
  if (parts.length <= 1) return parts;

  const final = parts.at(-1);
  const sharedNoun = SHARED_NOUNS.find((noun) => final.endsWith(noun));
  if (!sharedNoun) return parts;

  return parts.map((part, index) => {
    if (index === parts.length - 1 || part.endsWith(sharedNoun)) return part;
    if (/^(?:正面|側面|背面|情境|成品|作品)$/.test(part)) return `${part}${sharedNoun}`;
    return part;
  });
}
