export const AI_PARSER_RESPONSE_SCHEMA = Object.freeze({
  type: "object",
  required: ["intent", "assignments", "warnings"],
  additionalProperties: false,
});

const PERSONAL_PATTERNS = [
  [/\b[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}\b/g, "[已隱藏 Email]"],
  [/\b09\d{8}\b/g, "[已隱藏手機]"],
  [/[A-Z][12]\d{8}/g, "[已隱藏身分識別碼]"],
];

export function redactParserInput(value) {
  return PERSONAL_PATTERNS.reduce(
    (text, [pattern, replacement]) => text.replace(pattern, replacement),
    String(value ?? ""),
  );
}

export class DisabledAiParserProvider {
  constructor() {
    this.enabled = false;
    this.status = "not-configured";
  }

  async parse() {
    throw new Error("AI 雲端解析尚未設定");
  }
}
