const EXCEL_EXTENSIONS = new Set(["xls", "xlsx", "xlsm", "xlsb"]);
const EXCEL_MIME_TYPES = new Set([
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-excel.sheet.macroenabled.12",
  "application/vnd.ms-excel.sheet.binary.macroenabled.12",
]);

function text(value) {
  return String(value ?? "").trim();
}

function extensionOf(fileName) {
  const candidate = text(fileName).toLowerCase();
  const index = candidate.lastIndexOf(".");
  return index >= 0 ? candidate.slice(index + 1) : "";
}

export function detectCourseImportCapability({ fileName = "", mimeType = "" } = {}) {
  const extension = extensionOf(fileName);
  const normalizedMime = text(mimeType).toLowerCase().split(";")[0];
  if (EXCEL_EXTENSIONS.has(extension) || EXCEL_MIME_TYPES.has(normalizedMime)) {
    return Object.freeze({
      supported: false,
      format: "excel",
      code: "excel-parser-unavailable",
      reason: "Flowday 目前未加入 Excel 解析套件，無法安全讀取這個檔案。請在 Excel 將課表另存為 CSV（UTF-8）後再匯入。",
    });
  }
  if (extension === "ics" || normalizedMime === "text/calendar") {
    return Object.freeze({ supported: true, format: "ics", code: null, reason: "" });
  }
  if (extension === "tsv" || normalizedMime === "text/tab-separated-values") {
    return Object.freeze({ supported: true, format: "tsv", code: null, reason: "" });
  }
  if (
    extension === "csv"
    || normalizedMime === "text/csv"
    || normalizedMime === "application/csv"
  ) {
    return Object.freeze({ supported: true, format: "csv", code: null, reason: "" });
  }
  return Object.freeze({
    supported: false,
    format: "unknown",
    code: "unsupported-course-import-format",
    reason: "Flowday 只能匯入 CSV、TSV 或 iCalendar（.ics）課表。檔案沒有被讀取或寫入。",
  });
}

function parserIssue(code, message, extra = {}) {
  return Object.freeze({ code, message, ...extra });
}

/**
 * RFC 4180 相容的文字切分器。保留每一列的原始文字與起始行號，
 * 即使欄位數不一致也不丟棄，讓預覽頁能指出真正出錯的位置。
 */
export function parseDelimitedCourseRows(source, { delimiter = "," } = {}) {
  const input = String(source ?? "").replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  if (![",", "\t"].includes(delimiter)) {
    throw new TypeError("delimiter must be a comma or tab");
  }
  const rows = [];
  const issues = [];
  let fields = [];
  let field = "";
  let raw = "";
  let quoted = false;
  let line = 1;
  let rowStartLine = 1;

  const finishRow = () => {
    fields.push(field);
    const isBlank = fields.every((value) => !text(value));
    if (!isBlank) {
      rows.push(Object.freeze({
        rowNumber: rowStartLine,
        values: Object.freeze([...fields]),
        sourceText: raw.replace(/\n$/, ""),
      }));
    }
    fields = [];
    field = "";
    raw = "";
    rowStartLine = line;
  };

  for (let index = 0; index < input.length; index += 1) {
    const character = input[index];
    raw += character;
    if (quoted) {
      if (character === '"' && input[index + 1] === '"') {
        field += '"';
        raw += input[index + 1];
        index += 1;
      } else if (character === '"') {
        quoted = false;
      } else {
        field += character;
        if (character === "\n") line += 1;
      }
      continue;
    }
    if (character === '"' && field === "") {
      quoted = true;
    } else if (character === delimiter) {
      fields.push(field);
      field = "";
    } else if (character === "\n") {
      line += 1;
      finishRow();
    } else {
      field += character;
    }
  }

  if (quoted) {
    issues.push(parserIssue(
      "unterminated-quoted-field",
      `第 ${rowStartLine} 行有未結束的引號，該列會保留供修正。`,
      { rowNumber: rowStartLine },
    ));
  }
  if (field || fields.length || raw) finishRow();
  return Object.freeze({ rows: Object.freeze(rows), issues: Object.freeze(issues) });
}

function unfoldIcsLines(source) {
  const physical = String(source ?? "").replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split("\n");
  const logical = [];
  physical.forEach((line, index) => {
    if (/^[ \t]/.test(line) && logical.length) {
      logical[logical.length - 1].value += line.slice(1);
      logical[logical.length - 1].endLine = index + 1;
      return;
    }
    logical.push({ value: line, startLine: index + 1, endLine: index + 1 });
  });
  return logical;
}

function decodeIcsText(value) {
  return String(value ?? "")
    .replace(/\\n/gi, "\n")
    .replace(/\\,/g, ",")
    .replace(/\\;/g, ";")
    .replace(/\\\\/g, "\\");
}

function parseContentLine(line) {
  const colon = line.value.indexOf(":");
  if (colon <= 0) return null;
  const descriptor = line.value.slice(0, colon);
  const rawValue = line.value.slice(colon + 1);
  const [rawName, ...rawParams] = descriptor.split(";");
  const params = {};
  rawParams.forEach((parameter) => {
    const equal = parameter.indexOf("=");
    if (equal <= 0) return;
    params[parameter.slice(0, equal).toUpperCase()] = parameter.slice(equal + 1).replace(/^"|"$/g, "");
  });
  return Object.freeze({
    name: rawName.toUpperCase(),
    params: Object.freeze(params),
    value: decodeIcsText(rawValue),
    rawValue,
    lineNumber: line.startLine,
    sourceText: line.value,
  });
}

/** 純 ICS 結構解析；日期與課程語意驗證由 import plan 層負責。 */
export function parseIcsCourseEvents(source) {
  const lines = unfoldIcsLines(source);
  const issues = [];
  const events = [];
  const markers = lines.map((line) => line.value.trim().toUpperCase());
  if (!markers.includes("BEGIN:VCALENDAR") || !markers.includes("END:VCALENDAR")) {
    return Object.freeze({
      events: Object.freeze([]),
      issues: Object.freeze([parserIssue(
        "invalid-ics-container",
        "檔案缺少完整的 VCALENDAR 開頭或結尾，Flowday 未匯入其中內容。",
      )]),
    });
  }
  let current = null;
  lines.forEach((line) => {
    const marker = line.value.trim().toUpperCase();
    if (marker === "BEGIN:VEVENT") {
      if (current) {
        issues.push(parserIssue(
          "nested-vevent",
          `第 ${line.startLine} 行在前一個行程結束前又開始新行程。`,
          { rowNumber: line.startLine },
        ));
      }
      current = {
        rowNumber: line.startLine,
        endLine: line.endLine,
        properties: new Map(),
        sourceLines: [line.value],
      };
      return;
    }
    if (marker === "END:VEVENT") {
      if (!current) {
        issues.push(parserIssue(
          "orphan-vevent-end",
          `第 ${line.startLine} 行出現沒有開頭的 VEVENT 結尾。`,
          { rowNumber: line.startLine },
        ));
        return;
      }
      current.sourceLines.push(line.value);
      current.endLine = line.endLine;
      const properties = Object.fromEntries(
        [...current.properties.entries()].map(([name, values]) => [name, Object.freeze(values)]),
      );
      events.push(Object.freeze({
        rowNumber: current.rowNumber,
        endLine: current.endLine,
        properties: Object.freeze(properties),
        sourceText: current.sourceLines.join("\n"),
      }));
      current = null;
      return;
    }
    if (!current) return;
    current.sourceLines.push(line.value);
    current.endLine = line.endLine;
    const property = parseContentLine(line);
    if (!property) {
      if (line.value.trim()) {
        issues.push(parserIssue(
          "invalid-ics-content-line",
          `第 ${line.startLine} 行不是有效的 iCalendar 欄位，已保留供修正。`,
          { rowNumber: line.startLine, sourceText: line.value },
        ));
      }
      return;
    }
    if (!current.properties.has(property.name)) current.properties.set(property.name, []);
    current.properties.get(property.name).push(property);
  });
  if (current) {
    issues.push(parserIssue(
      "unterminated-vevent",
      `第 ${current.rowNumber} 行開始的 VEVENT 沒有結尾，該行程未匯入。`,
      { rowNumber: current.rowNumber, sourceText: current.sourceLines.join("\n") },
    ));
  }
  if (!events.length && !issues.length) {
    issues.push(parserIssue("empty-ics-calendar", "iCalendar 檔案中沒有可匯入的 VEVENT。"));
  }
  return Object.freeze({ events: Object.freeze(events), issues: Object.freeze(issues) });
}

export function firstIcsProperty(event, name) {
  return event?.properties?.[String(name).toUpperCase()]?.[0] ?? null;
}
