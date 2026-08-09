import { isValidLocalDate, isValidLocalTime } from "../domain/thing-contract.js";

export const DELIVERY_DOMAIN_VERSION = 1;

export const DELIVERY_LIMITS = Object.freeze({
  assignmentType: 80,
  platform: 120,
  url: 2_048,
  specification: 5_000,
  filenameRule: 240,
  penaltyRule: 2_000,
  estimatedMinutes: 525_600,
  memberName: 120,
  members: 50,
  divisionOfWork: 5_000,
  teamName: 120,
});

export class DeliveryValidationError extends Error {
  constructor(field, message) {
    super(message);
    this.name = "DeliveryValidationError";
    this.field = field;
  }
}

function text(value, maximum) {
  return String(value ?? "").trim().slice(0, maximum);
}

function nullableDate(value, field) {
  const normalized = text(value, 10);
  if (normalized && !isValidLocalDate(normalized)) {
    throw new DeliveryValidationError(field, "日期格式不正確");
  }
  return normalized || null;
}

function nullableTime(value, field) {
  const normalized = text(value, 8);
  if (normalized && !isValidLocalTime(normalized)) {
    throw new DeliveryValidationError(field, "時間格式不正確");
  }
  return normalized ? normalized.slice(0, 5) : null;
}

export function normalizedExternalUrl(value, {
  field = "url",
  label = "網址",
} = {}) {
  const candidate = text(value, DELIVERY_LIMITS.url);
  if (!candidate) return "";
  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new DeliveryValidationError(field, `${label}格式不正確`);
  }
  if (!["https:", "http:"].includes(parsed.protocol)) {
    throw new DeliveryValidationError(field, `${label}只支援 HTTPS 或 HTTP`);
  }
  if (parsed.username || parsed.password) {
    throw new DeliveryValidationError(field, `${label}不可包含帳號或密碼`);
  }
  return parsed.href;
}

function membersFrom(value, previous = []) {
  const rows = Array.isArray(value)
    ? value
    : String(value ?? "").split(/\r?\n/).map((name) => ({ name }));
  const used = new Set();
  return rows
    .map((row) => (typeof row === "string" ? { name: row } : row ?? {}))
    .map((row, index) => {
      const name = text(row.name, DELIVERY_LIMITS.memberName);
      if (!name) return null;
      const matching = previous.find((item) => !used.has(item.id) && item.name === name);
      const positional = previous[index] && !used.has(previous[index].id)
        ? previous[index]
        : null;
      const id = text(row.id || matching?.id || positional?.id, 128)
        || `member-${index + 1}`;
      used.add(id);
      return {
        id,
        name,
        role: text(row.role, DELIVERY_LIMITS.memberName),
      };
    })
    .filter(Boolean)
    .slice(0, DELIVERY_LIMITS.members);
}

export function normalizeGroupDetails(value = {}, previous = {}) {
  const source = value && typeof value === "object" ? value : {};
  const previousSource = previous && typeof previous === "object" ? previous : {};
  const meetingDate = nullableDate(source.meetingDate ?? source.meeting_date, "groupMeetingDate");
  const meetingTime = nullableTime(source.meetingTime ?? source.meeting_time, "groupMeetingTime");
  if (meetingTime && !meetingDate) {
    throw new DeliveryValidationError("groupMeetingDate", "設定會議時間前請先選擇日期");
  }
  const sharedUrl = normalizedExternalUrl(
    source.sharedUrl ?? source.shared_url ?? source.sharedLinks?.[0]?.url,
    { field: "groupSharedUrl", label: "小組共用網址" },
  );
  const previousMembers = Array.isArray(previousSource.members) ? previousSource.members : [];
  return {
    schemaVersion: 1,
    teamName: text(source.teamName ?? source.team_name, DELIVERY_LIMITS.teamName),
    members: membersFrom(source.membersText ?? source.members ?? [], previousMembers),
    divisionOfWork: text(
      source.divisionOfWork ?? source.division_of_work,
      DELIVERY_LIMITS.divisionOfWork,
    ),
    meetingDate,
    meetingTime,
    sharedLinks: sharedUrl
      ? [{
          id: text(source.sharedLinks?.[0]?.id, 128) || "group-shared-link-1",
          label: text(source.sharedLinkLabel ?? source.sharedLinks?.[0]?.label, 120) || "小組共用連結",
          url: sharedUrl,
        }]
      : [],
  };
}

export function groupDetailsForDisplay(value = {}) {
  try {
    return normalizeGroupDetails(value);
  } catch {
    const source = value && typeof value === "object" ? value : {};
    return normalizeGroupDetails({
      teamName: source.teamName ?? source.team_name,
      members: source.members,
      divisionOfWork: source.divisionOfWork ?? source.division_of_work,
    });
  }
}

function officialDueKey(input) {
  const dueAt = String(input?.dueAt ?? "");
  const [date = "", time = ""] = dueAt.split("T");
  return date ? `${date}T${time || "23:59"}` : "";
}

export function normalizeAssignmentDelivery(input = {}, existing = {}) {
  const estimatedRaw = input.estimatedMinutes;
  let estimatedMinutes = null;
  if (estimatedRaw !== "" && estimatedRaw != null) {
    const numeric = Number(estimatedRaw);
    if (!Number.isFinite(numeric) || numeric < 0 || numeric > DELIVERY_LIMITS.estimatedMinutes) {
      throw new DeliveryValidationError("estimatedMinutes", "預估時間必須是有效的分鐘數");
    }
    estimatedMinutes = Math.round(numeric);
  }
  const suggestedStartDate = nullableDate(input.suggestedStartDate, "suggestedStartDate");
  const actualStartDate = nullableDate(input.actualStartDate, "actualStartDate");
  const internalDueDate = nullableDate(input.internalDueDate, "internalDueDate");
  const internalDueTime = nullableTime(input.internalDueTime, "internalDueTime");
  if (internalDueTime && !internalDueDate) {
    throw new DeliveryValidationError("internalDueDate", "設定組內時間前請先選擇組內截止日期");
  }
  const officialKey = officialDueKey(input);
  const internalKey = internalDueDate
    ? `${internalDueDate}T${internalDueTime || "23:59"}`
    : "";
  if (officialKey && internalKey && internalKey > officialKey) {
    throw new DeliveryValidationError("internalDueDate", "組內截止不可晚於正式截止");
  }
  const isGroupAssignment = Boolean(input.isGroupAssignment);
  return {
    assignmentType: text(input.assignmentType, DELIVERY_LIMITS.assignmentType),
    suggestedStartDate,
    actualStartDate,
    estimatedMinutes,
    submissionPlatform: text(input.submissionPlatform, DELIVERY_LIMITS.platform),
    submissionUrl: normalizedExternalUrl(input.submissionUrl, {
      field: "submissionUrl",
      label: "上傳平台網址",
    }),
    deliverySpecification: text(
      input.deliverySpecification,
      DELIVERY_LIMITS.specification,
    ),
    filenameRule: text(input.filenameRule, DELIVERY_LIMITS.filenameRule),
    penaltyRule: text(input.penaltyRule, DELIVERY_LIMITS.penaltyRule),
    isGroupAssignment,
    internalDueDate: isGroupAssignment ? internalDueDate : null,
    internalDueTime: isGroupAssignment ? internalDueTime : null,
    // Keep previously entered team context when the group switch is turned off.
    // Re-enabling the switch restores it; only group-specific deadlines are cleared.
    groupDetails: normalizeGroupDetails(input.groupDetails, existing.groupDetails),
  };
}

export function pendingDeliverables(assignment = {}) {
  return (Array.isArray(assignment.deliverables) ? assignment.deliverables : [])
    .filter((item) => !item.done);
}

function filenamePart(value, fallback) {
  const normalized = String(value ?? "")
    .normalize("NFKC")
    .replace(/[\u0000-\u001f<>:"/\\|?*]/g, "-")
    .replace(/\.{2,}/g, ".")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[.\s_-]+|[.\s_-]+$/g, "");
  return (normalized || fallback).slice(0, 120);
}

export function generateSubmissionFilename({
  template,
  studentId,
  studentName,
  assignmentTitle,
  extension,
} = {}) {
  const rule = text(template, DELIVERY_LIMITS.filenameRule)
    || "學號_姓名_作業名稱";
  const replacements = {
    學號: filenamePart(studentId, "未填學號"),
    姓名: filenamePart(studentName, "未填姓名"),
    作業名稱: filenamePart(assignmentTitle, "未命名作業"),
  };
  let filename = rule;
  Object.entries(replacements).forEach(([token, value]) => {
    filename = filename
      .replaceAll(`{${token}}`, value)
      .replaceAll(`[${token}]`, value)
      .replaceAll(token, value);
  });
  filename = filenamePart(filename, replacements.作業名稱);
  const normalizedExtension = filenamePart(String(extension ?? "").replace(/^\./, ""), "");
  if (normalizedExtension
    && !filename.toLocaleLowerCase("en-US").endsWith(`.${normalizedExtension.toLocaleLowerCase("en-US")}`)) {
    filename = `${filename}.${normalizedExtension}`;
  }
  return filename.slice(0, 240);
}

export function buildDeliveryShareText({ assignment = {}, courseName = "" } = {}) {
  const lines = [
    "Flowday 小組作業分享卡",
    `作業：${text(assignment.title, 500) || "未命名作業"}`,
  ];
  if (courseName) lines.push(`課程：${text(courseName, 200)}`);
  if (assignment.dueAt) lines.push(`正式截止：${String(assignment.dueAt).replace("T", " ")}`);
  if (assignment.internalDueDate) {
    lines.push(`組內截止：${assignment.internalDueDate}${assignment.internalDueTime ? ` ${assignment.internalDueTime}` : ""}`);
  }
  if (assignment.deliverySpecification) {
    lines.push(`交付規格：${text(assignment.deliverySpecification, DELIVERY_LIMITS.specification)}`);
  }
  const group = groupDetailsForDisplay(assignment.groupDetails);
  if (group.divisionOfWork) lines.push(`分工：${group.divisionOfWork}`);
  group.sharedLinks.forEach((link) => lines.push(`${link.label}：${link.url}`));
  return lines.join("\n");
}
