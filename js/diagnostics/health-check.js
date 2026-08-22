import { APP_METADATA } from "../metadata.js?v=20";
import {
  CLOUD_DB_SCHEMA_VERSION,
  LOCAL_DB_SCHEMA_VERSION,
  entityTypesForCloudSchema,
} from "../data/schema.js";
import { REQUIRED_ROUTE_NAMES, ROUTES } from "../route-definitions.js";
import { SCHOOL_CALENDAR_DATA_VERSION } from "../school-calendar/constants.js";
import { validateSchoolCalendarEvent } from "../school-calendar/schema.js";
import { getSchoolCalendarState } from "../school-calendar/store.js";
import {
  DIAGNOSTICS_STORAGE_KEY,
  diagnosticsSummary,
  getIssues,
  reportIssue,
  resolveIssue,
} from "./diagnostics.js";

export const HEALTH_STORAGE_KEY = "flowday.health.v1";

let lastResult = null;
let checking = false;

function nowIso() {
  return new Date().toISOString();
}

function check(id, ok, severity, title, details, recommendation, issueType = "health-check") {
  return { id, ok: Boolean(ok), severity, title, details, recommendation, issueType };
}

function isValidDateTime(value) {
  if (!value) return true;
  if (!/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2})?$/.test(String(value))) return false;
  const [datePart, timePart = "12:00"] = String(value).split("T");
  const [year, month, day] = datePart.split("-").map(Number);
  const [hour, minute] = timePart.split(":").map(Number);
  const date = new Date(year, month - 1, day, hour, minute);
  return date.getFullYear() === year
    && date.getMonth() === month - 1
    && date.getDate() === day
    && date.getHours() === hour
    && date.getMinutes() === minute;
}

function duplicateIds(state) {
  const seen = new Set();
  const duplicates = new Set();
  ["courses", "assignments", "tasks", "deliverables", "requirements", "gradingCriteria", "resources"]
    .forEach((name) => {
      (state[name] ?? []).forEach((item) => {
        if (!item?.id) return;
        if (seen.has(item.id)) duplicates.add(item.id);
        seen.add(item.id);
      });
    });
  return [...duplicates];
}

function stateChecks(state = {}) {
  const collections = [
    "courses",
    "assignments",
    "tasks",
    "deliverables",
    "requirements",
    "gradingCriteria",
    "resources",
  ];
  const results = [];
  const routeNames = new Set(ROUTES.map((route) => route.name));
  const missingRoutes = REQUIRED_ROUTE_NAMES.filter((name) => !routeNames.has(name));
  results.push(check(
    "router-routes",
    missingRoutes.length === 0,
    "嚴重",
    "主要頁面路由不完整",
    missingRoutes.length ? `缺少：${missingRoutes.join("、")}` : "主要頁面路由皆已註冊",
    "重新載入 App Shell；若仍發生，請進入安全模式。",
  ));
  const invalidCollections = collections.filter((name) => !Array.isArray(state[name]));
  results.push(check(
    "state-schema",
    invalidCollections.length === 0,
    "嚴重",
    "中央資料結構不完整",
    invalidCollections.length ? `缺少：${invalidCollections.join("、")}` : "主要資料集合皆可讀取",
    "重新載入 App Shell；若仍發生，請匯出診斷報告。",
  ));
  if (invalidCollections.length) return results;

  const courses = new Set(state.courses.map((course) => course.id));
  const assignments = new Map(state.assignments.map((assignment) => [assignment.id, assignment]));
  const orphanAssignments = state.assignments.filter((assignment) => !courses.has(assignment.courseId));
  results.push(check(
    "assignment-course-relation",
    orphanAssignments.length === 0,
    "錯誤",
    "部分作業找不到所屬課程",
    `${orphanAssignments.length} 份作業需要重新確認課程`,
    "開啟問題詳情後返回作業列表，重新選擇課程。",
  ));

  const ownedNames = ["tasks", "deliverables", "requirements", "gradingCriteria", "resources"];
  const orphans = ownedNames.flatMap((name) =>
    state[name].filter((item) => !assignments.has(item.assignmentId)).map((item) => ({ name, item })),
  );
  results.push(check(
    "owned-item-relation",
    orphans.length === 0,
    "錯誤",
    "部分作業項目失去關聯",
    `${orphans.length} 個項目找不到原作業`,
    "保留目前資料並匯出診斷報告，不要清除作業。",
  ));

  const tasks = new Map(state.tasks.map((task) => [task.id, task]));
  const invalidNextTasks = state.assignments.filter((assignment) => {
    if (!assignment.nextStepId) return false;
    const task = tasks.get(assignment.nextStepId);
    return !task || task.assignmentId !== assignment.id;
  });
  results.push(check(
    "next-task-relation",
    invalidNextTasks.length === 0,
    "警告",
    "部分作業的下一步已不存在",
    `${invalidNextTasks.length} 份作業需要重新選擇下一步`,
    "進入作業詳情，重新設定下一步。",
  ));

  const invalidDates = [
    ...state.assignments
      .filter((assignment) => !isValidDateTime(assignment.dueAt))
      .map((assignment) => assignment.id),
    ...state.tasks
      .filter((task) => task.scheduledDate && !isValidDateTime(task.scheduledDate))
      .map((task) => task.id),
  ];
  results.push(check(
    "date-validity",
    invalidDates.length === 0,
    "錯誤",
    "部分日期格式無法使用",
    `${invalidDates.length} 個日期需要重新設定`,
    "開啟相關作業，重新選擇截止日期或安排日期。",
  ));

  const contradictions = state.assignments.filter((assignment) => {
    const items = [
      ...state.tasks.filter((task) => task.assignmentId === assignment.id),
      ...state.deliverables.filter((item) => item.assignmentId === assignment.id),
    ];
    const allDone = items.length > 0 && items.every((item) => item.done);
    return Boolean(assignment.completedAt) && items.length > 0 && !allDone;
  });
  results.push(check(
    "completion-consistency",
    contradictions.length === 0,
    "警告",
    "完成狀態與項目進度不同",
    `${contradictions.length} 份作業已標記完成，但仍有未勾選項目`,
    "這不會自動改動資料；可重新開啟作業確認項目狀態。",
  ));

  const duplicates = duplicateIds(state);
  results.push(check(
    "duplicate-ids",
    duplicates.length === 0,
    "嚴重",
    "資料識別碼發生重複",
    `${duplicates.length} 個識別碼重複`,
    "請先匯出診斷報告並保留目前資料，不要重複建立內容。",
  ));

  const preferences = state.preferences ?? {};
  const preferenceValid = ["auto", "light", "dark"].includes(preferences.theme)
    && ["detailed", "compact"].includes(preferences.assignmentViewMode)
    && ["detailed", "compact"].includes(preferences.courseViewMode)
    && typeof preferences.preserveAssignmentFilters === "boolean";
  results.push(check(
    "preference-schema",
    preferenceValid,
    "警告",
    "部分顯示偏好需要修復",
    preferenceValid ? "偏好格式正確" : "主題或顯示模式格式不正確",
    "Flowday 可保留稱呼與資料，只重設顯示偏好。",
  ));
  return results;
}

function activeRows(rows) {
  return (Array.isArray(rows) ? rows : []).filter((row) => !row?.deleted_at);
}

function canonicalRelationIssues(snapshot = {}) {
  const courses = new Set(activeRows(snapshot.courses).map((row) => row.id));
  const things = activeRows(snapshot.things);
  const thingsById = new Map(things.map((row) => [row.id, row]));
  const assignmentDetails = activeRows(snapshot.assignment_details);
  const examDetails = activeRows(snapshot.exam_details);
  const projectDetails = activeRows(snapshot.project_details);
  const blocks = activeRows(snapshot.item_blocks);
  const blocksById = new Map(blocks.map((row) => [row.id, row]));
  const scheduleRules = activeRows(snapshot.course_schedule_rules);
  const scheduleRuleIds = new Set(scheduleRules.map((row) => row.id));
  const tags = new Set(activeRows(snapshot.tags).map((row) => row.id));
  const issues = [];

  things.forEach((thing) => {
    if (thing.course_id && !courses.has(thing.course_id)) {
      issues.push({ code: "missing-course", entityType: "things", entityId: thing.id });
    }
    const nextAction = String(thing.legacy_payload?.next_action ?? "").trim();
    const nextBlock = nextAction ? blocksById.get(nextAction) : null;
    if (nextAction && (!nextBlock || nextBlock.thing_id !== thing.id)) {
      issues.push({ code: "missing-next-action", entityType: "things", entityId: thing.id });
    }
  });
  assignmentDetails.forEach((detail) => {
    if (thingsById.get(detail.thing_id)?.type !== "assignment") {
      issues.push({ code: "invalid-assignment-detail", entityType: "assignment_details", entityId: detail.id });
    }
  });
  examDetails.forEach((detail) => {
    if (thingsById.get(detail.thing_id)?.type !== "exam") {
      issues.push({ code: "invalid-exam-detail", entityType: "exam_details", entityId: detail.id });
    }
  });
  projectDetails.forEach((detail) => {
    if (!thingsById.has(detail.thing_id)
      || (detail.parent_thing_id && !thingsById.has(detail.parent_thing_id))) {
      issues.push({ code: "invalid-project-detail", entityType: "project_details", entityId: detail.id });
    }
  });
  blocks.forEach((block) => {
    if (!thingsById.has(block.thing_id)
      || (block.stage_id && !thingsById.has(block.stage_id))) {
      issues.push({ code: "orphan-block", entityType: "item_blocks", entityId: block.id });
    }
  });
  activeRows(snapshot.thing_reminders).forEach((row) => {
    if (!thingsById.has(row.thing_id)) {
      issues.push({ code: "orphan-reminder", entityType: "thing_reminders", entityId: row.id });
    }
  });
  ["item_links", "item_attachments"].forEach((entityType) => {
    activeRows(snapshot[entityType]).forEach((row) => {
      if (!thingsById.has(row.thing_id)) {
        issues.push({ code: "orphan-item-data", entityType, entityId: row.id });
      }
    });
  });
  scheduleRules.forEach((row) => {
    if (!courses.has(row.course_id)) {
      issues.push({ code: "orphan-schedule-rule", entityType: "course_schedule_rules", entityId: row.id });
    }
  });
  activeRows(snapshot.course_occurrence_exceptions).forEach((row) => {
    if (!scheduleRuleIds.has(row.schedule_rule_id)) {
      issues.push({ code: "orphan-schedule-exception", entityType: "course_occurrence_exceptions", entityId: row.id });
    }
  });
  activeRows(snapshot.thing_tags).forEach((row) => {
    if (!thingsById.has(row.thing_id) || !tags.has(row.tag_id)) {
      issues.push({ code: "orphan-tag-link", entityType: "thing_tags", entityId: row.id });
    }
  });
  return issues;
}

function canonicalDateIssues(snapshot = {}) {
  const issues = [];
  const dateTimeFields = [
    ["start_date", "start_time"],
    ["end_date", "end_time"],
    ["due_date", "due_time"],
  ];
  activeRows(snapshot.things).forEach((thing) => {
    dateTimeFields.forEach(([dateKey, timeKey]) => {
      const date = thing[dateKey];
      const time = thing[timeKey];
      if (time && !date) {
        issues.push({ entityType: "things", entityId: thing.id, field: timeKey });
        return;
      }
      if (date && !isValidDateTime(`${date}${time ? `T${String(time).slice(0, 5)}` : ""}`)) {
        issues.push({ entityType: "things", entityId: thing.id, field: dateKey });
      }
    });
  });
  activeRows(snapshot.item_blocks).forEach((block) => {
    if (block.due_time && !block.due_date) {
      issues.push({ entityType: "item_blocks", entityId: block.id, field: "due_time" });
    } else if (block.due_date && !isValidDateTime(
      `${block.due_date}${block.due_time ? `T${String(block.due_time).slice(0, 5)}` : ""}`,
    )) {
      issues.push({ entityType: "item_blocks", entityId: block.id, field: "due_date" });
    }
  });
  return issues;
}

async function runtimeChecks(runtime, { deep = false } = {}) {
  if (!runtime) return [];
  const results = [];
  const localReady = Boolean(runtime.local);
  const repositoryReady = Boolean(runtime.repository?.snapshot);
  results.push(check(
    "runtime-data-layer",
    localReady && repositoryReady,
    "嚴重",
    "本機資料層尚未完成啟動",
    localReady && repositoryReady ? "IndexedDB 與中央 Repository 已連線" : "無法讀取本機資料或中央 Repository",
    "請保留目前頁面並重新載入；若仍發生，請進入安全模式。",
  ));
  if (!localReady || !repositoryReady) return results;

  if (deep) {
    let indexedDbWritable = false;
    const probeId = `healthIndexedDbProbe:${crypto.randomUUID()}`;
    try {
      const marker = { checkedAt: nowIso(), accountId: runtime.accountId ?? "local" };
      await runtime.local.putMetadata(probeId, marker);
      const stored = await runtime.local.getMetadata(probeId);
      indexedDbWritable = stored?.checkedAt === marker.checkedAt
        && stored?.accountId === marker.accountId;
    } catch {
      indexedDbWritable = false;
    } finally {
      try {
        await runtime.local.removeMetadata?.(probeId);
      } catch {
        // 探測清理由下一次同帳號 metadata 維護處理，不影響正式資料。
      }
    }
    results.push(check(
      "indexeddb-read-write",
      indexedDbWritable,
      "嚴重",
      "本機資料庫無法安全寫入",
      indexedDbWritable ? "IndexedDB 暫存寫入、讀回與清理探測成功" : "IndexedDB 寫入或讀回探測失敗",
      "未儲存內容請先保留在畫面；確認 Safari 儲存空間後重試。",
    ));
  }

  let snapshot = {};
  try {
    snapshot = runtime.repository.snapshot();
  } catch {
    snapshot = null;
  }
  results.push(check(
    "canonical-snapshot",
    Boolean(snapshot && typeof snapshot === "object"),
    "嚴重",
    "統一資料快照無法讀取",
    snapshot ? "Schema 3 統一資料可讀取" : "中央 Repository 無法建立安全快照",
    "請進入安全模式並匯出診斷報告，不要清除本機資料。",
  ));
  if (snapshot) {
    const relationIssues = canonicalRelationIssues(snapshot);
    results.push(check(
      "canonical-relations",
      relationIssues.length === 0,
      "錯誤",
      "統一資料中有失去關聯的項目",
      relationIssues.length ? `${relationIssues.length} 個 Schema 3 關聯需要檢查` : "課程、事項、區塊、提醒與標籤關聯正常",
      "資料仍保留；請查看問題摘要後修正關聯，不要重建示範資料。",
    ));
    const dateIssues = canonicalDateIssues(snapshot);
    results.push(check(
      "canonical-dates",
      dateIssues.length === 0,
      "錯誤",
      "統一資料中有無效日期",
      dateIssues.length ? `${dateIssues.length} 個日期或時間組合不合法` : "Schema 3 日期與時間關係正常",
      "開啟相關項目重新確認日期；Flowday 不會自行猜測日期。",
    ));
  }

  let migration = runtime.schema3Migration ?? null;
  try {
    migration ??= await runtime.local.getMetadata("schema3EntityMigration");
  } catch {
    migration = null;
  }
  results.push(check(
    "schema3-migration",
    migration?.ok === true,
    "嚴重",
    "統一資料遷移尚未完整通過",
    migration?.ok === true
      ? "Schema 3 migration 與驗證已完成"
      : migration?.reason || migration?.error || "找不到已通過的 migration 紀錄",
    "保留舊資料與 lastKnownGood；請在安全模式重新檢查，不要刪除舊資料。",
  ));

  let outbox = [];
  let conflicts = [];
  try {
    [outbox, conflicts] = await Promise.all([
      runtime.local.listOutbox(),
      runtime.local.listConflicts(),
    ]);
  } catch {
    results.push(check(
      "sync-queue-readable",
      false,
      "嚴重",
      "同步佇列無法讀取",
      "無法確認待同步操作與衝突",
      "本機資料仍應保留；請進入安全模式並匯出診斷報告。",
    ));
    return results;
  }
  results.push(check(
    "sync-conflicts",
    conflicts.length === 0,
    "錯誤",
    "同步有尚未處理的衝突",
    conflicts.length ? `${conflicts.length} 項衝突需要選擇版本` : "沒有未處理同步衝突",
    "前往帳號與同步查看差異；Flowday 不會無聲覆蓋。",
  ));

  const cloudEnabled = runtime.config?.supabase?.enabled === true;
  const cloudSchemaVersion = Number(runtime.config?.cloudDbSchema ?? CLOUD_DB_SCHEMA_VERSION) || 1;
  const cloudTypes = new Set(entityTypesForCloudSchema(cloudSchemaVersion));
  const pending = outbox.filter((mutation) => mutation.status !== "conflict");
  const unsupported = pending.filter((mutation) => !cloudTypes.has(mutation.entityType));
  const reportsSyncedWithPending = runtime.sync?.state?.().status === "synced" && pending.length > 0;
  results.push(check(
    "sync-status-consistency",
    !reportsSyncedWithPending,
    "錯誤",
    "同步狀態與待送資料不一致",
    reportsSyncedWithPending
      ? `畫面顯示已同步，但仍有 ${pending.length} 項留在 Outbox`
      : pending.length
        ? `${pending.length} 項變更正安全等待同步`
        : "同步狀態與 Outbox 一致",
    "請勿清除本機資料；使用帳號與同步重新整理狀態。",
  ));
  if (cloudEnabled) {
    results.push(check(
      "cloud-schema-compatibility",
      cloudSchemaVersion >= 2 && unsupported.length === 0,
      "警告",
      "雲端資料模型尚未完整支援目前版本",
      unsupported.length
        ? `${unsupported.length} 項 Schema 3 變更只保存在本機；Cloud Schema ${cloudSchemaVersion}`
        : `Local Schema ${LOCAL_DB_SCHEMA_VERSION}，Cloud Schema ${cloudSchemaVersion}`,
      "待 Cloud Schema 2 經 dry-run、RLS 與雙帳號驗證後再啟用；目前資料不會丟失。",
    ));
  }

  const syncState = runtime.sync?.state?.() ?? {};
  const realtimeRequired = cloudEnabled && runtime.offline !== true;
  const realtimeHealthy = !realtimeRequired || syncState.realtimeStatus === "subscribed";
  const realtimeSeverity = ["unavailable", "disconnected"].includes(syncState.realtimeStatus)
    ? "警告"
    : "資訊";
  results.push(check(
    "realtime-subscription",
    realtimeHealthy,
    realtimeSeverity,
    "即時更新暫時無法連線",
    realtimeHealthy
      ? realtimeRequired ? "Realtime subscription 已進入 SUBSCRIBED" : "目前模式不需要 Realtime"
      : "資料仍安全保存在此裝置，一般資料庫同步可繼續運作",
    "保持網路連線即可自動重試；不需要清除本機資料。",
  ));

  if (deep && cloudEnabled && runtime.offline !== true) {
    let databaseReadable = false;
    let databaseDetail = "找不到可用的安全讀取連線";
    try {
      const client = runtime.sync?.client ?? runtime.auth?.client;
      let query = client?.from?.("courses")?.select?.("id")?.eq?.("user_id", runtime.accountId);
      if (typeof query?.limit === "function") query = query.limit(1);
      if (query) {
        const { error } = await query;
        databaseReadable = !error;
        databaseDetail = error ? "安全讀取探測未完成" : "RLS 範圍內的唯讀探測成功";
      }
    } catch {
      databaseReadable = false;
      databaseDetail = "安全讀取探測發生連線錯誤";
    }
    results.push(check(
      "database-read-probe",
      databaseReadable,
      "錯誤",
      "雲端資料庫暫時無法讀取",
      databaseDetail,
      "本機資料與待同步操作仍保留；恢復連線後重新執行深度檢查。",
    ));
  }

  const needsAuth = cloudEnabled && runtime.offline !== true;
  const authReady = !needsAuth
    || (runtime.authState?.status === "authenticated" && Boolean(runtime.accountId));
  results.push(check(
    "runtime-auth",
    authReady,
    "錯誤",
    "雲端帳號工作階段不可用",
    authReady ? "目前帳號模式與環境設定一致" : "Staging 已啟用雲端，但目前沒有可用登入工作階段",
    "重新登入 Google；本機已保存資料與 Outbox 不會被清除。",
  ));
  return results;
}

function schoolCalendarChecks() {
  const calendar = getSchoolCalendarState();
  const results = [];
  const browserRuntime = typeof globalThis.window !== "undefined";
  results.push(check(
    "school-calendar-ready",
    calendar.ready || !browserRuntime,
    "錯誤",
    "校務行事曆尚未載入",
    calendar.ready
      ? "App 內校務資料已載入"
      : browserRuntime
        ? "南臺科技大學校務資料尚未完成載入"
        : "非瀏覽器測試環境不執行啟動載入",
    "到設定重新載入 App 內已驗證的官方資料。",
    "school-calendar-import",
  ));
  if (!calendar.ready) return results;

  const invalid = calendar.events.filter((event) => !validateSchoolCalendarEvent(event).ok);
  results.push(check(
    "school-calendar-dates",
    invalid.length === 0,
    "錯誤",
    "部分校務事件日期無法使用",
    invalid.length ? `${invalid.length} 筆官方事件格式或日期區間不正確` : "校務事件日期與必要欄位皆有效",
    "保留官方原文並查看問題詳情，不要自行推測日期。",
    "school-calendar-invalid-date",
  ));

  const ids = new Set();
  const fingerprints = new Set();
  const duplicates = calendar.events.filter((event) => {
    const duplicate = ids.has(event.id) || fingerprints.has(event.sourceFingerprint);
    ids.add(event.id);
    fingerprints.add(event.sourceFingerprint);
    return duplicate;
  });
  results.push(check(
    "school-calendar-duplicates",
    duplicates.length === 0,
    "錯誤",
    "校務事件出現重複",
    duplicates.length ? `${duplicates.length} 筆事件識別碼或來源指紋重複` : "校務事件識別碼與來源指紋皆唯一",
    "重新載入 App 內資料；使用者狀態不會被刪除。",
    "school-calendar-duplicate",
  ));
  results.push(check(
    "school-calendar-source-version",
    calendar.metadata?.sourceRevision === SCHOOL_CALENDAR_DATA_VERSION,
    "警告",
    "校務資料版本需要更新",
    `目前資料版本：${calendar.metadata?.sourceRevision ?? "未載入"}`,
    "重新載入 App Shell，再到設定重新載入校務資料。",
    "school-calendar-source-version",
  ));
  return results;
}

export function requiresBottomSafeArea(win) {
  const navigator = win?.navigator ?? {};
  const isStandalone = navigator.standalone === true
    || Boolean(win?.matchMedia?.("(display-mode: standalone)")?.matches);
  return isStandalone;
}

function browserChecks(environment = {}) {
  const win = environment.window ?? globalThis.window;
  const doc = environment.document ?? globalThis.document;
  if (!win || !doc) return [];
  const results = [];
  const requiredIds = ["app", "sheet-root", "toast-root"];
  const missingDom = requiredIds.filter((id) => !doc.getElementById(id));
  results.push(check(
    "required-dom",
    missingDom.length === 0,
    "嚴重",
    "頁面必要元件未載入",
    missingDom.length ? `缺少：${missingDom.join("、")}` : "必要頁面元件皆存在",
    "重新載入 App Shell。",
  ));

  const ids = [...doc.querySelectorAll("[id]")].map((element) => element.id).filter(Boolean);
  const duplicateDomIds = ids.filter((id, index) => ids.indexOf(id) !== index);
  results.push(check(
    "duplicate-dom-ids",
    duplicateDomIds.length === 0,
    "警告",
    "頁面元件名稱發生重複",
    `${new Set(duplicateDomIds).size} 個 DOM ID 重複`,
    "重新進入目前頁面；若仍發生，請保留診斷報告。",
  ));

  const overflow = (doc.documentElement?.scrollWidth ?? 0) > (win.innerWidth ?? 0) + 1;
  results.push(check(
    "horizontal-overflow",
    !overflow,
    "警告",
    "頁面出現水平溢位",
    overflow ? "內容寬度超過目前 iPhone 畫面" : "頁面寬度正常",
    "切回直向並重新進入此頁；若仍發生，請回報目前頁面。",
  ));

  const bottomNav = doc.querySelector(".bottom-nav");
  const safeAreaApplied = !requiresBottomSafeArea(win)
    || !bottomNav
    || String(win.getComputedStyle?.(bottomNav)?.paddingBottom ?? "").trim() !== "0px";
  results.push(check(
    "bottom-safe-area",
    safeAreaApplied,
    "警告",
    "底部安全區可能未套用",
    safeAreaApplied ? "底部導覽保有安全距離" : "底部導覽未偵測到安全距離",
    "在 standalone PWA 檢查 Home Indicator 是否遮住按鈕。",
  ));

  const inaccessibleButtons = [...doc.querySelectorAll("button")].filter((button) =>
    !String(button.getAttribute("aria-label") || button.textContent || "").trim(),
  );
  results.push(check(
    "button-contract",
    inaccessibleButtons.length === 0,
    "警告",
    "部分按鈕缺少可操作名稱",
    `${inaccessibleButtons.length} 個按鈕無法由 VoiceOver 清楚辨識`,
    "重新進入目前頁面；若仍發生，請回報按鈕所在位置。",
  ));

  let storageWritable = true;
  try {
    const key = "flowday.health.storage-probe";
    win.localStorage.setItem(key, "1");
    storageWritable = win.localStorage.getItem(key) === "1";
    win.localStorage.removeItem(key);
  } catch {
    storageWritable = false;
  }
  results.push(check(
    "local-storage",
    storageWritable,
    "警告",
    "裝置偏好無法正常保存",
    storageWritable ? "localStorage 可讀寫" : "Safari 阻止或無法完成儲存",
    "確認 Safari 網站資料設定與可用空間。",
  ));

  let diagnosticsReadable = true;
  try {
    const serialized = win.localStorage.getItem(DIAGNOSTICS_STORAGE_KEY);
    if (serialized) {
      const parsed = JSON.parse(serialized);
      diagnosticsReadable = Array.isArray(parsed?.issues);
    }
  } catch {
    diagnosticsReadable = false;
  }
  results.push(check(
    "diagnostics-storage",
    diagnosticsReadable,
    "警告",
    "問題中心紀錄無法讀取",
    diagnosticsReadable ? "問題中心資料格式正常" : "問題中心資料損壞或儲存不可用",
    "目前問題仍會保留在本次開啟期間；可匯出診斷報告後重新載入。",
  ));
  return results;
}

function statusFor(results) {
  const failures = results.filter((result) => !result.ok);
  if (failures.some((result) => ["嚴重", "錯誤"].includes(result.severity))) return "發現問題";
  if (failures.some((result) => result.severity === "警告")) return "需要注意";
  return "正常";
}

function persistResult(result, environment = {}) {
  lastResult = result;
  const win = environment.window ?? globalThis.window;
  try {
    win?.localStorage?.setItem(HEALTH_STORAGE_KEY, JSON.stringify(result));
  } catch {
    // 健康檢查結果仍保留在本次記憶體，不可遞迴回報。
  }
}

function syncHealthIssues(results) {
  const existing = getIssues();
  results.forEach((result) => {
    const fingerprint = `health:${result.id}`;
    const previous = existing.find((issue) => issue.fingerprint === fingerprint);
    if (result.ok) {
      if (previous && !previous.resolved) resolveIssue(previous.id, true);
      return;
    }
    if (result.severity === "資訊") return;
    reportIssue({
      type: result.issueType ?? "health-check",
      fingerprint,
      title: result.title,
      location: "設定 → 系統與診斷 → 系統檢查",
      blockedAction: "確認 Flowday 系統狀態",
      reason: result.details,
      recommendation: result.recommendation,
      severity: result.severity,
      technicalSummary: `Health check failed: ${result.id}`,
    });
  });
}

export function manifestConfigurationMatches(manifest, {
  pageUrl = "https://flowday.invalid/",
  manifestPath = "./manifest.webmanifest",
  basePath = "./",
} = {}) {
  if (!manifest?.start_url || !manifest?.scope) return false;
  const manifestUrl = new URL(manifestPath, pageUrl);
  const expectedScope = new URL(basePath, pageUrl).href;
  const expectedStart = new URL(`${basePath}#/`, pageUrl).href;
  const actualScope = new URL(manifest.scope, manifestUrl).href;
  const actualStart = new URL(manifest.start_url, manifestUrl).href;
  return actualStart === expectedStart && actualScope === expectedScope;
}

async function assetChecks(environment = {}) {
  const fetcher = environment.fetch ?? globalThis.fetch;
  if (typeof fetcher !== "function" || environment.skipNetwork === true) return [];
  const assets = [
    ["manifest", "./manifest.webmanifest", "Manifest"],
    ["offline-page", "./offline.html", "離線頁"],
    ["icon-192", "./icons/flowday-icon-192.png", "192 圖示"],
    ["icon-512", "./icons/flowday-icon-512.png", "512 圖示"],
    ["apple-icon", "./icons/apple-touch-icon.png", "Apple Touch Icon"],
    ["school-calendar-data", "./data/school-calendars/stust-115.json", "校務行事曆資料"],
  ];
  const checks = await Promise.all(assets.map(async ([id, path, label]) => {
    try {
      const response = await fetcher(path, { cache: "no-store" });
      return check(
        id,
        response.ok,
        "錯誤",
        `${label}無法載入`,
        response.ok ? `${label}可正常讀取` : `${label}回應 ${response.status}`,
        "重新載入 App Shell；若仍發生，請檢查目前版本快取。",
      );
    } catch {
      return check(
        id,
        false,
        "警告",
        `${label}暫時無法確認`,
        "目前離線或資源請求失敗",
        "恢復網路後重新執行系統檢查。",
      );
    }
  }));

  try {
    const manifestResponse = await fetcher("./manifest.webmanifest", { cache: "no-store" });
    const manifest = manifestResponse.ok ? await manifestResponse.clone().json() : null;
    const win = environment.window ?? globalThis.window;
    const runtimeConfig = environment.runtimeConfig ?? null;
    const origin = win?.location?.origin || "https://flowday.invalid";
    const pageUrl = win?.location?.href || `${origin}${runtimeConfig?.basePath || "/"}`;
    checks.push(check(
      "manifest-config",
      manifestConfigurationMatches(manifest, {
        pageUrl,
        manifestPath: runtimeConfig?.manifestPath || "./manifest.webmanifest",
        basePath: runtimeConfig?.basePath || "./",
      }),
      "錯誤",
      "PWA 啟動路徑不正確",
      manifest ? `start_url ${manifest.start_url}，scope ${manifest.scope}` : "Manifest 無法解析",
      "重新載入 App Shell；不要清除作業資料。",
    ));
  } catch {
    checks.push(check(
      "manifest-config",
      false,
      "警告",
      "PWA 啟動設定暫時無法確認",
      "目前無法讀取 Manifest 內容",
      "恢復網路後重新執行系統檢查。",
    ));
  }

  try {
    const workerResponse = await fetcher("./service-worker.js", { cache: "no-store" });
    const workerText = workerResponse.ok ? await workerResponse.text() : "";
    const hasAppShell = [
      "./index.html",
      "./offline.html",
      "./js/app.js",
      "./js/views/safe-mode.js",
      "./js/views/school-calendar.js",
      "./data/school-calendars/stust-115.json",
    ].every((path) => workerText.includes(path));
    checks.push(check(
      "service-worker-version",
      workerText.includes(APP_METADATA.serviceWorkerCache),
      "錯誤",
      "Service Worker 與目前版本不一致",
      workerText ? "快取名稱與 App metadata 不一致" : "Service Worker 無法讀取",
      "重新載入 App Shell；如仍顯示舊版，關閉 PWA 後重新開啟。",
    ));
    checks.push(check(
      "app-shell",
      hasAppShell,
      "錯誤",
      "離線 App Shell 不完整",
      hasAppShell ? "主要離線資源已列入快取" : "Service Worker 缺少必要 App Shell 路徑",
      "重新載入 App Shell；若仍發生，請匯出診斷報告。",
    ));
  } catch {
    checks.push(check(
      "service-worker-version",
      false,
      "警告",
      "Service Worker 版本暫時無法確認",
      "目前離線或 Service Worker 請求失敗",
      "恢復網路後重新執行系統檢查。",
    ));
  }

  const win = environment.window ?? globalThis.window;
  checks.push(check(
    "service-worker-support",
    !win?.isSecureContext || "serviceWorker" in (win.navigator ?? {}),
    "警告",
    "Service Worker 無法使用",
    win?.isSecureContext ? "安全環境中找不到 Service Worker 支援" : "目前非 HTTPS，僅能檢查 Safari UI",
    win?.isSecureContext ? "重新載入 App Shell。" : "使用 HTTPS 測試 standalone PWA。",
  ));
  return checks;
}

export async function runSystemHealthCheck({
  state = {},
  environment = {},
  runtime = null,
  report = true,
} = {}) {
  if (checking) return lastResult ?? {
    status: "需要注意",
    checkedAt: null,
    checks: [],
    summary: { passed: 0, warning: 0, error: 0 },
  };
  checking = true;
  try {
    const checks = [
      ...stateChecks(state),
      ...await runtimeChecks(runtime, { deep: true }),
      ...schoolCalendarChecks(),
      ...browserChecks(environment),
      ...await assetChecks({ ...environment, runtimeConfig: runtime?.config }),
    ];
    const failures = checks.filter((item) => !item.ok);
    const result = {
      status: statusFor(checks),
      checkedAt: nowIso(),
      appVersion: APP_METADATA.appVersion,
      buildId: APP_METADATA.buildId,
      checks,
      summary: {
        passed: checks.length - failures.length,
        info: failures.filter((item) => item.severity === "資訊").length,
        warning: failures.filter((item) => item.severity === "警告").length,
        error: failures.filter((item) => ["錯誤", "嚴重"].includes(item.severity)).length,
      },
    };
    persistResult(result, environment);
    if (report) syncHealthIssues(checks);
    return result;
  } finally {
    checking = false;
  }
}

export async function runQuickHealthCheck({
  state = {},
  environment = {},
  runtime = null,
  report = false,
} = {}) {
  if (checking) return lastResult ?? {
    status: "需要注意",
    checkedAt: null,
    checks: [],
    summary: { passed: 0, info: 0, warning: 0, error: 0 },
  };
  checking = true;
  try {
    const checks = [
      ...stateChecks(state),
      ...await runtimeChecks(runtime, { deep: false }),
      ...schoolCalendarChecks(),
      ...browserChecks(environment),
    ];
    const failures = checks.filter((item) => !item.ok);
    const result = {
      mode: "quick",
      status: statusFor(checks),
      checkedAt: nowIso(),
      appVersion: APP_METADATA.appVersion,
      buildId: APP_METADATA.buildId,
      checks,
      summary: {
        passed: checks.length - failures.length,
        info: failures.filter((item) => item.severity === "資訊").length,
        warning: failures.filter((item) => item.severity === "警告").length,
        error: failures.filter((item) => ["錯誤", "嚴重"].includes(item.severity)).length,
      },
    };
    persistResult(result, environment);
    if (report) syncHealthIssues(checks);
    return result;
  } finally {
    checking = false;
  }
}

export function getLastHealthResult(environment = {}) {
  if (lastResult) return lastResult;
  const win = environment.window ?? globalThis.window;
  try {
    const parsed = JSON.parse(win?.localStorage?.getItem(HEALTH_STORAGE_KEY) || "null");
    if (parsed?.status && Array.isArray(parsed.checks)) lastResult = parsed;
  } catch {
    lastResult = null;
  }
  return lastResult;
}

export function healthSummary() {
  const health = getLastHealthResult();
  const diagnostics = diagnosticsSummary();
  return {
    status: health?.status ?? diagnostics.status,
    checkedAt: health?.checkedAt ?? null,
    mode: health?.mode === "quick" ? "quick" : health?.checkedAt ? "deep" : null,
    passed: health?.summary?.passed ?? 0,
    warning: health?.summary?.warning ?? 0,
    error: health?.summary?.error ?? 0,
  };
}

export function __resetHealthCheckForTests() {
  lastResult = null;
  checking = false;
}
