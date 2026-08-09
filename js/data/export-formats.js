function active(rows = []) {
  return (Array.isArray(rows) ? rows : []).filter((row) => !row?.deleted_at);
}

function text(value) {
  return String(value ?? "").trim();
}

function spreadsheetSafe(value) {
  const candidate = text(value);
  return /^[=+\-@]/.test(candidate) ? `'${candidate}` : candidate;
}

function csvCell(value) {
  const candidate = spreadsheetSafe(value).replaceAll('"', '""');
  return `"${candidate}"`;
}

function canonicalThings(snapshot = {}) {
  const things = active(snapshot.things);
  const canonicalIds = new Set(things.map((thing) => thing.id));
  const legacyAssignments = active(snapshot.assignments)
    .filter((assignment) => !canonicalIds.has(assignment.id))
    .map((assignment) => ({
      ...assignment,
      type: "assignment",
      start_date: null,
      due_date: assignment.due_date,
      due_time: assignment.has_time ? assignment.due_time : null,
      completed_at: assignment.completed_at,
    }));
  return [...things, ...legacyAssignments];
}

function typeLabel(type) {
  return {
    assignment: "作業",
    exam: "考試",
    "course-session": "課程行程",
    "school-event": "校務事件",
    reminder: "提醒",
    "personal-event": "個人行程",
    "project-stage": "專案階段",
    draft: "草稿",
    "inbox-item": "收件匣",
  }[type] ?? "項目";
}

function addLocalDays(dateKey, amount) {
  const [year, month, day] = String(dateKey).split("-").map(Number);
  const date = new Date(year, month - 1, day, 12);
  date.setDate(date.getDate() + amount);
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}

function icsDate(value) {
  return String(value ?? "").replaceAll("-", "");
}

function icsLocalDateTime(date, time) {
  return `${icsDate(date)}T${String(time).slice(0, 5).replace(":", "")}00`;
}

function icsTimestamp(value) {
  const date = value instanceof Date ? value : new Date(value);
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

function icsText(value) {
  return String(value ?? "")
    .replaceAll("\\", "\\\\")
    .replace(/\r?\n/g, "\\n")
    .replaceAll(",", "\\,")
    .replaceAll(";", "\\;");
}

function foldIcsLine(line) {
  const chunks = [];
  let chunk = "";
  let bytes = 0;
  for (const character of line) {
    const size = new TextEncoder().encode(character).length;
    if (chunk && bytes + size > 73) {
      chunks.push(chunk);
      chunk = ` ${character}`;
      bytes = 1 + size;
    } else {
      chunk += character;
      bytes += size;
    }
  }
  if (chunk) chunks.push(chunk);
  return chunks.join("\r\n");
}

function thingIcsDate(thing) {
  const usesDueDate = thing.type === "assignment" && thing.due_date;
  const startDate = usesDueDate ? thing.due_date : thing.start_date ?? thing.due_date;
  const startTime = usesDueDate ? thing.due_time : thing.start_time ?? thing.due_time;
  if (!startDate) return null;
  const endDate = usesDueDate ? startDate : thing.end_date ?? startDate;
  const endTime = usesDueDate ? null : thing.end_time;
  return {
    startDate,
    startTime: String(startTime ?? "").slice(0, 5),
    endDate,
    endTime: String(endTime ?? "").slice(0, 5),
    allDay: Boolean(thing.all_day || !startTime),
  };
}

function reminderAlarmLines(reminder) {
  if (reminder.trigger_type === "absolute" && reminder.scheduled_for) {
    return [
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      `TRIGGER;VALUE=DATE-TIME:${icsTimestamp(reminder.scheduled_for)}`,
      "DESCRIPTION:Flowday 提醒",
      "END:VALARM",
    ];
  }
  const offset = Math.max(0, Number(reminder.offset_minutes) || 0);
  const duration = offset > 0 && offset % 1440 === 0
    ? `-P${offset / 1440}D`
    : `-PT${offset}M`;
  return [
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    `TRIGGER:${duration}`,
    "DESCRIPTION:Flowday 提醒",
    "END:VALARM",
  ];
}

function thingToIcsLines(thing, courseName, reminders, dtstamp) {
  const date = thingIcsDate(thing);
  if (!date) return [];
  const lines = [
    "BEGIN:VEVENT",
    `UID:flowday-${String(thing.type ?? "item").replace(/[^a-z0-9-]/gi, "-")}-${String(thing.id).replace(/[^a-z0-9-]/gi, "-")}@flowday.local`,
    `DTSTAMP:${icsTimestamp(dtstamp)}`,
  ];
  if (date.allDay) {
    lines.push(`DTSTART;VALUE=DATE:${icsDate(date.startDate)}`);
    lines.push(`DTEND;VALUE=DATE:${icsDate(addLocalDays(date.endDate, 1))}`);
  } else {
    lines.push(`DTSTART;TZID=Asia/Taipei:${icsLocalDateTime(date.startDate, date.startTime)}`);
    if (date.endTime) {
      lines.push(`DTEND;TZID=Asia/Taipei:${icsLocalDateTime(date.endDate, date.endTime)}`);
    }
  }
  lines.push(`SUMMARY:${icsText(thing.title || "未命名項目")}`);
  lines.push(`DESCRIPTION:${icsText([
    "Flowday 行事曆匯出",
    `類型：${typeLabel(thing.type)}`,
    `課程：${courseName || "未分類"}`,
    `狀態：${thing.status || "未設定"}`,
  ].join("\n"))}`);
  lines.push(`CATEGORIES:${icsText(typeLabel(thing.type))}`);
  reminders.forEach((reminder) => lines.push(...reminderAlarmLines(reminder)));
  lines.push("END:VEVENT");
  return lines;
}

export function flowdayIcsEventCount(snapshot = {}) {
  return canonicalThings(snapshot).filter((thing) => thingIcsDate(thing)).length;
}

export function buildFlowdayIcs(snapshot = {}, {
  name = "Flowday 行事曆",
  dtstamp = new Date(),
} = {}) {
  const courseNames = new Map(
    active(snapshot.courses).map((course) => [course.id, text(course.name)]),
  );
  const remindersByThing = new Map();
  active(snapshot.thing_reminders)
    .filter((reminder) => reminder.enabled !== false)
    .forEach((reminder) => {
      const rows = remindersByThing.get(reminder.thing_id) ?? [];
      rows.push(reminder);
      remindersByThing.set(reminder.thing_id, rows);
    });
  const events = canonicalThings(snapshot)
    .flatMap((thing) => thingToIcsLines(
      thing,
      courseNames.get(thing.course_id),
      remindersByThing.get(thing.id) ?? [],
      dtstamp,
    ));
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Flowday//Personal Agenda//ZH-TW",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${icsText(name)}`,
    ...events,
    "END:VCALENDAR",
  ];
  return `${lines.map(foldIcsLine).join("\r\n")}\r\n`;
}

export function buildFlowdayCsv(snapshot = {}) {
  const courses = active(snapshot.courses);
  const courseNames = new Map(courses.map((course) => [course.id, course.name]));
  const things = canonicalThings(snapshot);
  const headers = [
    "資料類型",
    "標題",
    "課程",
    "狀態",
    "開始日期",
    "開始時間",
    "截止日期",
    "截止時間",
    "完成時間",
  ];
  const rows = [
    ...courses.map((course) => [
      "課程",
      course.name,
      "",
      course.archived_at ? "已封存" : "使用中",
      "",
      "",
      "",
      "",
      "",
    ]),
    ...things.map((thing) => [
      typeLabel(thing.type),
      thing.title,
      courseNames.get(thing.course_id) ?? "未分類",
      thing.status,
      thing.start_date,
      thing.start_time,
      thing.due_date,
      thing.due_time,
      thing.completed_at,
    ]),
  ];
  return `\uFEFF${[headers, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n")}`;
}

export function buildReadableSemesterSummary(snapshot = {}, {
  semesterId = null,
  generatedAt = new Date().toISOString(),
} = {}) {
  const courses = active(snapshot.courses)
    .filter((course) => !semesterId || course.semester_id === semesterId);
  const courseIds = new Set(courses.map((course) => course.id));
  const things = canonicalThings(snapshot)
    .filter((thing) => !semesterId || thing.semester_id === semesterId || courseIds.has(thing.course_id));
  const blocks = active(snapshot.item_blocks);
  const lines = [
    "Flowday 學期摘要",
    `產生時間：${generatedAt}`,
    `範圍：${semesterId || "目前全部資料"}`,
    `課程：${courses.length} 門`,
    `作業：${things.filter((thing) => thing.type === "assignment").length} 份`,
    `考試：${things.filter((thing) => thing.type === "exam").length} 場`,
    "",
  ];
  courses.forEach((course) => {
    const courseThings = things.filter((thing) => thing.course_id === course.id);
    lines.push(`## ${text(course.name) || "未命名課程"}`);
    lines.push(`老師：${text(course.teacher) || "未設定"}`);
    lines.push(`教室：${text(course.room) || "未設定"}`);
    if (!courseThings.length) {
      lines.push("目前沒有作業或考試。", "");
      return;
    }
    courseThings
      .sort((left, right) => (
        String(left.due_date ?? left.start_date ?? "9999-12-31")
          .localeCompare(String(right.due_date ?? right.start_date ?? "9999-12-31"))
        || text(left.title).localeCompare(text(right.title), "zh-Hant")
      ))
      .forEach((thing) => {
        const relatedBlocks = blocks.filter((block) => block.thing_id === thing.id);
        const done = relatedBlocks.filter((block) => block.completed).length;
        const date = thing.due_date ?? thing.start_date ?? "未設定日期";
        lines.push(`- [${typeLabel(thing.type)}] ${text(thing.title) || "未命名"}｜${thing.status}｜${date}${relatedBlocks.length ? `｜${done}/${relatedBlocks.length} 項` : ""}`);
      });
    lines.push("");
  });
  const unclassified = things.filter((thing) => !thing.course_id || !courseIds.has(thing.course_id));
  if (unclassified.length) {
    lines.push("## 未分類內容");
    unclassified.forEach((thing) => {
      lines.push(`- [${typeLabel(thing.type)}] ${text(thing.title) || "未命名"}`);
    });
    lines.push("");
  }
  return lines.join("\n").trimEnd();
}

export const __exportFormatInternals = Object.freeze({
  spreadsheetSafe,
  csvCell,
  addLocalDays,
  thingIcsDate,
});
