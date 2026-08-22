import { initialAssignments, initialCourses, initialSettings } from "./mock-data.js";
import { runStateTransaction } from "./diagnostics/operations.js";
import { combineDateTime, dueLabel, getDayDistance, localDateKey, todayKey } from "./utils/date.js";
import { uid } from "./utils/dom.js";
import { loadPreferences, normalizePreferences, savePreferences } from "./utils/preferences.js";

const clone = (value) => structuredClone(value);
const listeners = new Set();
let lastCreate = { signature: "", at: 0, id: "" };
const ASSIGNMENT_STATUS_FILTERS = new Set(["全部", "未開始", "進行中"]);
const ASSIGNMENT_SORTS = new Set(["最快到期", "最近建立", "優先度", "完成進度"]);
const ASSIGNMENT_ROUTE_NAMES = new Set([
  "assignments",
  "assignment-detail",
  "assignment-edit",
  "completed-assignments",
]);

function defaultAdvancedFilters() {
  return {
    courseId: "",
    overdueOnly: false,
    highPriorityOnly: false,
  };
}

function defaultAssignmentListUi(preferences) {
  return {
    searchQuery: "",
    statusFilter: "全部",
    advancedFilters: defaultAdvancedFilters(),
    sortMode: ASSIGNMENT_SORTS.has(preferences.assignmentSort)
      ? preferences.assignmentSort
      : "最快到期",
    searchOpen: false,
    restoreNoticePending: false,
  };
}

function normalizeAssignmentData(courses, assignments, preferences = initialSettings) {
  const normalizedPreferences = {
    ...clone(initialSettings),
    ...normalizePreferences({ ...clone(initialSettings), ...clone(preferences) }),
  };
  const normalized = {
    courses: clone(courses),
    assignments: [],
    tasks: [],
    deliverables: [],
    requirements: [],
    gradingCriteria: [],
    resources: [],
    preferences: normalizedPreferences,
    ui: {
      assignmentList: defaultAssignmentListUi(normalizedPreferences),
      quickPaste: {
        sourceText: "",
        parsed: null,
      },
      home: {
        showCompleted: false,
      },
    },
  };

  assignments.forEach((source) => {
    const {
      subtasks = [],
      deliverables = [],
      teacherRequirements = [],
      gradingCriteria = [],
      resources = [],
      progress: _legacyProgress,
      ...assignment
    } = clone(source);
    normalized.assignments.push({
      ...assignment,
      archived: Boolean(assignment.archived),
      completedAt:
        assignment.completedAt
        ?? (assignment.status === "已完成"
          ? assignment.updatedAt ?? assignment.dueAt ?? combineDateTime(localDateKey(), "12:00")
          : null),
      manualInProgress:
        assignment.manualInProgress
        ?? (assignment.status === "進行中"),
      createdAt: assignment.createdAt || combineDateTime(localDateKey(), "12:00"),
    });
    subtasks.forEach((task, index) => {
      normalized.tasks.push({
        ...task,
        assignmentId: assignment.id,
        order: index,
        scheduledDate: task.scheduledDate ?? (task.today ? todayKey() : null),
      });
    });
    deliverables.forEach((item, index) => {
      normalized.deliverables.push({ ...item, assignmentId: assignment.id, order: index });
    });
    teacherRequirements.forEach((title, index) => {
      normalized.requirements.push({
        id: uid("requirement"),
        assignmentId: assignment.id,
        title,
        order: index,
      });
    });
    gradingCriteria.forEach((title, index) => {
      normalized.gradingCriteria.push({
        id: uid("criterion"),
        assignmentId: assignment.id,
        title,
        order: index,
      });
    });
    resources.forEach((resource, index) => {
      normalized.resources.push({ ...resource, assignmentId: assignment.id, order: index });
    });
  });

  return normalized;
}

const initialSnapshot = normalizeAssignmentData(initialCourses, initialAssignments, {
  ...initialSettings,
  ...loadPreferences(),
});
let state = clone(initialSnapshot);

export function hydrateDurableState(input = {}, {
  preserveUi = false,
  sourceAction = "initialize",
} = {}) {
  const preferences = {
    ...clone(initialSettings),
    ...normalizePreferences({
      ...clone(initialSettings),
      ...loadPreferences(),
      ...clone(input.preferences ?? {}),
    }),
  };
  const defaultUi = {
    assignmentList: defaultAssignmentListUi(preferences),
    quickPaste: { sourceText: "", parsed: null },
    home: { showCompleted: false },
  };
  const previousUi = preserveUi ? clone(state.ui ?? {}) : {};
  state = {
    courses: clone(input.courses ?? []),
    assignments: clone(input.assignments ?? []),
    tasks: clone(input.tasks ?? []),
    deliverables: clone(input.deliverables ?? []),
    requirements: clone(input.requirements ?? []),
    gradingCriteria: clone(input.gradingCriteria ?? []),
    resources: clone(input.resources ?? []),
    preferences,
    ui: {
      ...defaultUi,
      ...previousUi,
      assignmentList: {
        ...defaultUi.assignmentList,
        ...(previousUi.assignmentList ?? {}),
      },
      quickPaste: {
        ...defaultUi.quickPaste,
        ...(previousUi.quickPaste ?? {}),
      },
      home: {
        ...defaultUi.home,
        ...(previousUi.home ?? {}),
      },
    },
  };
  emit(`hydrateDurableState:${sourceAction}`);
  return getState();
}

function protectedMutation({
  key,
  label,
  type,
  location,
  blockedAction,
  reason,
  recommendation,
  execute,
  failureValue = false,
  failWhen = (value) => value === false,
}) {
  const result = runStateTransaction({
    key,
    label,
    issueType: type,
    location,
    blockedAction,
    reason,
    recommendation,
    snapshot: () => state,
    rollback: (snapshot) => {
      state = snapshot;
      emit("rollback");
    },
    failWhen,
    execute,
  });
  return result.ok ? result.value : failureValue;
}

function emit(action = "change") {
  listeners.forEach((listener) => listener(getState(), action));
}

function assignmentRecord(id) {
  return state.assignments.find((assignment) => assignment.id === id);
}

function ordered(items, assignmentId) {
  return items
    .filter((item) => item.assignmentId === assignmentId)
    .sort((a, b) => a.order - b.order);
}

function assignmentItems(assignmentId) {
  return {
    subtasks: ordered(state.tasks, assignmentId),
    deliverables: ordered(state.deliverables, assignmentId),
    teacherRequirements: ordered(state.requirements, assignmentId).map((item) => item.title),
    gradingCriteria: ordered(state.gradingCriteria, assignmentId).map((item) => item.title),
    resources: ordered(state.resources, assignmentId),
  };
}

function progressFor(assignmentId) {
  const items = [
    ...state.tasks.filter((task) => task.assignmentId === assignmentId),
    ...state.deliverables.filter((item) => item.assignmentId === assignmentId),
  ];
  if (!items.length) return null;
  return Math.round((items.filter((item) => item.done).length / items.length) * 100);
}

function statusFor(record) {
  if (record.completedAt) return "已完成";
  const tasks = state.tasks.filter((task) => task.assignmentId === record.id);
  const deliveries = state.deliverables.filter((item) => item.assignmentId === record.id);
  const hasProgress = [...tasks, ...deliveries].some((item) => item.done);
  const hasSchedule = tasks.some((task) => task.scheduledDate);
  if (record.manualInProgress || record.nextStepId || hasProgress || hasSchedule) return "進行中";
  return "未開始";
}

function composedAssignment(record) {
  if (!record) return null;
  const actualProgress = progressFor(record.id);
  const status = statusFor(record);
  const progress = status === "已完成" ? 100 : actualProgress;
  const dueDistance = getDayDistance(record.dueAt);
  const displayStatus =
    status !== "已完成" && actualProgress === 100
      ? "待確認完成"
      : status;
  return {
    ...record,
    status,
    displayStatus,
    progress,
    actualProgress,
    progressLabel:
      actualProgress === null
        ? "未設定"
        : status === "未開始" && actualProgress === 0
          ? ""
          : `${progress}%`,
    spokenProgress:
      actualProgress === null
        ? "進度未設定"
        : status === "未開始" && actualProgress === 0
          ? ""
          : `完成百分之${progress}`,
    dueDistance,
    isOverdue: status !== "已完成" && Number.isFinite(dueDistance) && dueDistance < 0,
    hasDueDate: Number.isFinite(dueDistance),
    ...assignmentItems(record.id),
  };
}

function syncCompletionStatus(assignmentId) {
  return Boolean(assignmentRecord(assignmentId));
}

function replaceOwnedItems(collectionName, assignmentId, items, prefix) {
  const existing = new Map(
    state[collectionName]
      .filter((item) => item.assignmentId === assignmentId)
      .map((item) => [item.id, item]),
  );
  state[collectionName] = state[collectionName].filter((item) => item.assignmentId !== assignmentId);
  items
    .filter((item) => String(item.title ?? item).trim())
    .forEach((item, order) => {
      const value = typeof item === "string" ? { title: item } : item;
      const previous = existing.get(value.id);
      state[collectionName].push({
        ...previous,
        ...value,
        id: previous?.id ?? value.id ?? uid(prefix),
        assignmentId,
        title: String(value.title).trim(),
        order,
        ...(collectionName === "tasks"
          ? {
              done: value.done ?? previous?.done ?? false,
              scheduledDate: value.scheduledDate ?? previous?.scheduledDate ?? null,
            }
          : collectionName === "deliverables"
            ? { done: value.done ?? previous?.done ?? false }
            : {}),
      });
    });
}

function assignmentPayload(values, existing = {}) {
  const dueAt =
    values.dueAt !== undefined
      ? values.dueAt
      : values.dueDate
        ? combineDateTime(values.dueDate, values.dueTime)
        : existing.dueAt ?? "";
  return {
    title: String(values.title ?? existing.title ?? "").trim(),
    courseId: values.courseId ?? existing.courseId ?? "",
    dueAt: String(dueAt ?? ""),
    priority: values.priority ?? existing.priority ?? "中",
    description: String(values.description ?? existing.description ?? "").trim(),
    notes: String(values.notes ?? existing.notes ?? "").trim(),
    archived: values.archived ?? existing.archived ?? false,
    originalAnnouncement: String(
      values.originalAnnouncement ?? existing.originalAnnouncement ?? "",
    ),
    parserVersion: values.parserVersion ?? existing.parserVersion ?? "",
    parsedAt: values.parsedAt ?? existing.parsedAt ?? "",
    sourceSegments: clone(values.sourceSegments ?? existing.sourceSegments ?? []),
    parserWarnings: clone(values.parserWarnings ?? existing.parserWarnings ?? []),
    completedAt: values.completedAt ?? existing.completedAt ?? null,
    manualInProgress: values.manualInProgress ?? existing.manualInProgress ?? false,
  };
}

function applyRequestedStatus(assignment, status) {
  if (!status) return;
  if (status === "已完成") {
    assignment.completedAt ||= currentLocalDateTime();
    assignment.manualInProgress = false;
  } else if (status === "進行中") {
    assignment.completedAt = null;
    assignment.manualInProgress = true;
  } else if (status === "未開始") {
    assignment.completedAt = null;
    assignment.manualInProgress = false;
  }
}

function currentLocalDateTime(reference = new Date()) {
  const hour = String(reference.getHours()).padStart(2, "0");
  const minute = String(reference.getMinutes()).padStart(2, "0");
  return combineDateTime(localDateKey(reference), `${hour}:${minute}`);
}

export function getState() {
  return {
    ...state,
    assignments: state.assignments.map(composedAssignment),
  };
}

export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getCourse(courseId) {
  return state.courses.find((course) => course.id === courseId) ?? null;
}

export function getAssignment(assignmentId) {
  return composedAssignment(assignmentRecord(assignmentId));
}

export function selectAssignments({ includeArchived = false } = {}) {
  return state.assignments
    .filter((assignment) => includeArchived || !assignment.archived)
    .map(composedAssignment);
}

function assignmentListStateRecord() {
  const current = state.ui.assignmentList ?? {};
  current.searchQuery = String(current.searchQuery ?? "");
  current.statusFilter = ASSIGNMENT_STATUS_FILTERS.has(current.statusFilter)
    ? current.statusFilter
    : "全部";
  current.advancedFilters = {
    ...defaultAdvancedFilters(),
    ...(current.advancedFilters ?? {}),
  };
  current.sortMode = ASSIGNMENT_SORTS.has(current.sortMode)
    ? current.sortMode
    : state.preferences.assignmentSort ?? "最快到期";
  current.searchOpen = Boolean(current.searchOpen);
  current.restoreNoticePending = Boolean(current.restoreNoticePending);
  state.ui.assignmentList = current;
  return current;
}

function assignmentPriorityRank(priority) {
  return priority === "高" ? 0 : priority === "中" ? 1 : 2;
}

function compareDueDate(a, b) {
  const aMissing = !a.hasDueDate;
  const bMissing = !b.hasDueDate;
  if (aMissing !== bMissing) return Number(aMissing) - Number(bMissing);
  if (!aMissing) {
    const dateDifference = String(a.dueAt).localeCompare(String(b.dueAt));
    if (dateDifference) return dateDifference;
  }
  return 0;
}

function compareAssignmentStable(a, b) {
  return (
    assignmentPriorityRank(a.priority) - assignmentPriorityRank(b.priority)
    || (a.progress ?? -1) - (b.progress ?? -1)
    || String(a.createdAt ?? "").localeCompare(String(b.createdAt ?? ""))
    || a.title.localeCompare(b.title, "zh-Hant")
  );
}

function sortAssignmentsForList(assignments, sortMode) {
  return [...assignments].sort((a, b) => {
    if (sortMode === "最近建立") {
      return (
        String(b.createdAt ?? "").localeCompare(String(a.createdAt ?? ""))
        || a.title.localeCompare(b.title, "zh-Hant")
      );
    }
    if (sortMode === "優先度") {
      return (
        assignmentPriorityRank(a.priority) - assignmentPriorityRank(b.priority)
        || compareDueDate(a, b)
        || compareAssignmentStable(a, b)
      );
    }
    if (sortMode === "完成進度") {
      return (
        (b.progress ?? -1) - (a.progress ?? -1)
        || compareDueDate(a, b)
        || compareAssignmentStable(a, b)
      );
    }
    return compareDueDate(a, b) || compareAssignmentStable(a, b);
  });
}

function advancedFilterEntries(filters) {
  const entries = [];
  if (filters.courseId) {
    const course = getCourse(filters.courseId);
    entries.push({
      key: "courseId",
      label: course?.name ?? "未知課程",
      ariaLabel: `移除${course?.name ?? "未知"}課程篩選`,
    });
  }
  if (filters.highPriorityOnly) {
    entries.push({
      key: "highPriorityOnly",
      label: "高優先",
      ariaLabel: "移除高優先度篩選",
    });
  }
  if (filters.overdueOnly) {
    entries.push({
      key: "overdueOnly",
      label: "已逾期",
      ariaLabel: "移除已逾期篩選",
    });
  }
  return entries;
}

function assignmentEmptyReason({
  totalCount,
  searchQuery,
  statusFilter,
  advancedFilterCount,
}) {
  if (!totalCount) return "no-assignments";
  if (searchQuery && advancedFilterCount) return "search-and-advanced";
  if (searchQuery) return "search";
  if (advancedFilterCount) return "advanced";
  if (statusFilter === "未開始") return "not-started";
  if (statusFilter === "進行中") return "in-progress";
  return "no-results";
}

export function selectAssignmentList() {
  const list = assignmentListStateRecord();
  const activeAssignments = selectAssignments()
    .filter((assignment) => assignment.status !== "已完成");
  const query = list.searchQuery.trim().toLocaleLowerCase("zh-Hant");
  const filters = list.advancedFilters;
  const activeAdvancedFilters = advancedFilterEntries(filters);
  const filtered = activeAssignments.filter((assignment) => {
    if (
      list.statusFilter !== "全部"
      && assignment.status !== list.statusFilter
    ) return false;
    if (filters.overdueOnly && !assignment.isOverdue) return false;
    if (filters.highPriorityOnly && assignment.priority !== "高") return false;
    if (filters.courseId && assignment.courseId !== filters.courseId) return false;
    if (!query) return true;
    const course = getCourse(assignment.courseId);
    return `${assignment.title} ${course?.name ?? ""}`
      .toLocaleLowerCase("zh-Hant")
      .includes(query);
  });
  const assignments = sortAssignmentsForList(filtered, list.sortMode);
  const hasExtraFilters = Boolean(query || activeAdvancedFilters.length);
  const countLabel = hasExtraFilters
    ? `${assignments.length}／${activeAssignments.length} 份作業`
    : list.statusFilter === "全部"
      ? `${assignments.length} 份作業`
      : `${assignments.length} 份${list.statusFilter}`;
  return {
    assignments,
    totalCount: activeAssignments.length,
    visibleCount: assignments.length,
    searchQuery: list.searchQuery,
    statusFilter: list.statusFilter,
    advancedFilters: clone(filters),
    activeAdvancedFilters,
    advancedFilterCount: activeAdvancedFilters.length,
    sortMode: list.sortMode,
    viewMode: state.preferences.assignmentViewMode ?? "detailed",
    searchOpen: list.searchOpen,
    countLabel,
    emptyReason: assignments.length
      ? null
      : assignmentEmptyReason({
          totalCount: activeAssignments.length,
          searchQuery: query,
          statusFilter: list.statusFilter,
          advancedFilterCount: activeAdvancedFilters.length,
        }),
  };
}

export function setAssignmentSearchQuery(searchQuery) {
  assignmentListStateRecord().searchQuery = String(searchQuery ?? "");
  emit("setAssignmentSearchQuery");
}

export function setAssignmentSearchOpen(searchOpen) {
  assignmentListStateRecord().searchOpen = Boolean(searchOpen);
  emit("setAssignmentSearchOpen");
}

export function setAssignmentStatusFilter(statusFilter) {
  return protectedMutation({
    key: "filters:status",
    label: "切換作業狀態",
    type: "state-conflict",
    location: "作業 → 篩選",
    blockedAction: "切換作業狀態",
    reason: "篩選狀態無法更新",
    recommendation: "保留目前列表，重新選擇篩選條件。",
    failWhen: () => false,
    execute: () => {
      assignmentListStateRecord().statusFilter = ASSIGNMENT_STATUS_FILTERS.has(statusFilter)
        ? statusFilter
        : "全部";
      emit("setAssignmentStatusFilter");
      return true;
    },
  });
}

export function setAssignmentAdvancedFilters(updates = {}) {
  return protectedMutation({
    key: "filters:advanced",
    label: "套用進階篩選",
    type: "state-conflict",
    location: "作業 → 篩選",
    blockedAction: "套用進階篩選",
    reason: "篩選條件無法更新",
    recommendation: "目前列表會保留；重新開啟篩選後再試一次。",
    failWhen: () => false,
    execute: () => {
      const list = assignmentListStateRecord();
      list.advancedFilters = {
        ...list.advancedFilters,
        ...updates,
        courseId: String(updates.courseId ?? list.advancedFilters.courseId ?? ""),
        overdueOnly: Boolean(updates.overdueOnly ?? list.advancedFilters.overdueOnly),
        highPriorityOnly: Boolean(
          updates.highPriorityOnly ?? list.advancedFilters.highPriorityOnly,
        ),
      };
      emit("setAssignmentAdvancedFilters");
      return true;
    },
  });
}

export function clearAssignmentAdvancedFilter(key) {
  if (!(key in defaultAdvancedFilters())) return false;
  setAssignmentAdvancedFilters({ [key]: defaultAdvancedFilters()[key] });
  return true;
}

export function clearAssignmentAdvancedFilters() {
  return protectedMutation({
    key: "filters:clear-advanced",
    label: "清除進階篩選",
    type: "state-conflict",
    location: "作業 → 篩選",
    blockedAction: "清除進階篩選",
    reason: "篩選條件無法清除",
    recommendation: "重新進入作業頁後再試一次。",
    failWhen: () => false,
    execute: () => {
      assignmentListStateRecord().advancedFilters = defaultAdvancedFilters();
      emit("clearAssignmentAdvancedFilters");
      return true;
    },
  });
}

export function resetAssignmentListFilters() {
  return protectedMutation({
    key: "filters:reset",
    label: "重設作業篩選",
    type: "state-conflict",
    location: "作業 → 篩選",
    blockedAction: "重設全部篩選",
    reason: "暫時篩選狀態無法重設",
    recommendation: "重新載入作業頁後再試一次。",
    failWhen: () => false,
    execute: () => {
      const list = assignmentListStateRecord();
      list.searchQuery = "";
      list.statusFilter = "全部";
      list.advancedFilters = defaultAdvancedFilters();
      emit("resetAssignmentListFilters");
      return true;
    },
  });
}

export function setAssignmentSort(sortMode) {
  if (!ASSIGNMENT_SORTS.has(sortMode)) return false;
  return protectedMutation({
    key: "assignments:sort",
    label: "排序作業",
    type: "state-conflict",
    location: "作業",
    blockedAction: "更新作業排序",
    reason: "排序偏好無法更新",
    recommendation: "保留目前排序，重新選擇一次。",
    execute: () => {
      assignmentListStateRecord().sortMode = sortMode;
      state.preferences = { ...state.preferences, assignmentSort: sortMode };
      Object.assign(state.preferences, savePreferences(state.preferences));
      emit("setAssignmentSort");
      return true;
    },
  });
}

export function setAssignmentViewMode(viewMode) {
  if (!["detailed", "compact"].includes(viewMode)) return false;
  updatePreferences({ assignmentViewMode: viewMode });
  return true;
}

export function prepareAssignmentListForRoute(previousRouteName, nextRouteName) {
  if (
    !ASSIGNMENT_ROUTE_NAMES.has(previousRouteName)
    || ASSIGNMENT_ROUTE_NAMES.has(nextRouteName)
  ) return;
  const list = assignmentListStateRecord();
  const hasRestorableFilters =
    list.statusFilter !== "全部"
    || advancedFilterEntries(list.advancedFilters).length > 0;
  list.searchQuery = "";
  list.searchOpen = false;
  if (state.preferences.preserveAssignmentFilters) {
    list.restoreNoticePending = hasRestorableFilters;
    return;
  }
  list.statusFilter = "全部";
  list.advancedFilters = defaultAdvancedFilters();
  list.restoreNoticePending = false;
}

export function consumeAssignmentFilterRestoreNotice() {
  const list = assignmentListStateRecord();
  const pending = list.restoreNoticePending;
  list.restoreNoticePending = false;
  return pending;
}

export function selectFocusAssignment() {
  const active = selectAssignments().filter((assignment) => assignment.status !== "已完成");
  const rank = (assignment) => {
    if (assignment.isOverdue) return 0;
    if (assignment.dueDistance === 0) return 1;
    if (assignment.dueDistance === 1) return 2;
    if (assignment.priority === "高") return 3;
    if (!assignment.hasDueDate) return 5;
    return 4;
  };
  return [...active].sort((a, b) => (
    rank(a) - rank(b)
    || assignmentPriorityRank(a.priority) - assignmentPriorityRank(b.priority)
    || (a.progress ?? -1) - (b.progress ?? -1)
    || compareDueDate(a, b)
    || a.title.localeCompare(b.title, "zh-Hant")
  ))[0] ?? null;
}

export function selectTasksForDate(dateKey) {
  return state.tasks
    .filter((task) =>
      task.scheduledDate === dateKey
      && statusFor(assignmentRecord(task.assignmentId)) !== "已完成",
    )
    .map((task) => {
      const assignment = composedAssignment(assignmentRecord(task.assignmentId));
      return {
        ...task,
        assignmentTitle: assignment?.title ?? "",
        courseId: assignment?.courseId ?? "",
      };
    });
}

export function selectCourseStats(courseId) {
  const assignments = selectAssignments().filter((assignment) => assignment.courseId === courseId);
  const active = assignments.filter((assignment) => assignment.status !== "已完成");
  const nearest = [...active].sort((a, b) =>
    compareDueDate(a, b) || compareAssignmentStable(a, b),
  )[0] ?? null;
  return { assignments, active, completed: assignments.filter((item) => item.status === "已完成"), nearest };
}

export function createAssignment(values) {
  return protectedMutation({
    key: "assignment:create",
    label: "建立作業",
    type: "assignment-create-failed",
    location: "新增作業",
    blockedAction: "建立作業",
    reason: "作業資料不完整或建立期間發生中斷",
    recommendation: "目前輸入會保留；確認作業名稱與課程後再試一次。",
    failureValue: null,
    failWhen: (value) => !value,
    execute: () => {
      const payload = assignmentPayload(values);
      if (!payload.title || !payload.courseId) return null;

      const signature = JSON.stringify([payload.title, payload.courseId, payload.dueAt]);
      const now = Date.now();
      if (signature === lastCreate.signature && now - lastCreate.at < 900) return lastCreate.id;

      const id = values.id || uid("assignment");
      const assignment = {
        id,
        ...payload,
        createdAt: values.createdAt || combineDateTime(localDateKey(), "12:00"),
        nextStepId: "",
      };
      applyRequestedStatus(assignment, values.status);
      state.assignments.unshift(assignment);
      replaceOwnedItems("tasks", id, values.subtasks ?? [], "task");
      replaceOwnedItems("deliverables", id, values.deliverables ?? [], "delivery");
      replaceOwnedItems("requirements", id, values.teacherRequirements ?? [], "requirement");
      replaceOwnedItems("gradingCriteria", id, values.gradingCriteria ?? [], "criterion");
      replaceOwnedItems("resources", id, values.resources ?? [], "resource");
      assignment.nextStepId = state.tasks.some(
        (task) => task.assignmentId === id && task.id === values.nextTaskId,
      )
        ? values.nextTaskId
        : "";
      lastCreate = { signature, at: now, id };
      emit("createAssignment");
      return id;
    },
  });
}

export function updateAssignment(assignmentId, values) {
  return protectedMutation({
    key: `assignment:update:${assignmentId || "missing"}`,
    label: "儲存作業",
    type: "assignment-save-failed",
    location: `作業 → ${assignmentRecord(assignmentId)?.title || "已不存在的作業"} → 編輯`,
    blockedAction: "儲存修改",
    reason: assignmentRecord(assignmentId) ? "作業更新期間發生中斷" : "這份作業已不存在",
    recommendation: "目前輸入會保留；返回作業列表確認後再試一次。",
    execute: () => {
      const assignment = assignmentRecord(assignmentId);
      if (!assignment) return false;
      Object.assign(assignment, assignmentPayload(values, assignment));
      applyRequestedStatus(assignment, values.status);

      if (values.subtasks) replaceOwnedItems("tasks", assignmentId, values.subtasks, "task");
      if (values.deliverables) replaceOwnedItems("deliverables", assignmentId, values.deliverables, "delivery");
      if (values.teacherRequirements) {
        replaceOwnedItems("requirements", assignmentId, values.teacherRequirements, "requirement");
      }
      if (values.gradingCriteria) {
        replaceOwnedItems("gradingCriteria", assignmentId, values.gradingCriteria, "criterion");
      }
      if (values.resources) replaceOwnedItems("resources", assignmentId, values.resources, "resource");

      const tasks = ordered(state.tasks, assignmentId);
      if (assignment.nextStepId && !tasks.some((task) => task.id === assignment.nextStepId)) {
        assignment.nextStepId = tasks.find((task) => !task.done)?.id ?? tasks[0]?.id ?? "";
      }
      if (!values.status) syncCompletionStatus(assignmentId);
      emit("updateAssignment");
      return true;
    },
  });
}

export function deleteAssignment(assignmentId) {
  return protectedMutation({
    key: `assignment:delete:${assignmentId || "missing"}`,
    label: "刪除作業",
    type: "assignment-delete-failed",
    location: "作業詳情",
    blockedAction: "刪除作業",
    reason: assignmentRecord(assignmentId) ? "刪除期間發生中斷" : "這份作業已不存在",
    recommendation: "返回作業列表確認資料；若仍存在，可重新刪除。",
    execute: () => {
      if (!assignmentRecord(assignmentId)) return false;
      state.assignments = state.assignments.filter((item) => item.id !== assignmentId);
      ["tasks", "deliverables", "requirements", "gradingCriteria", "resources"].forEach((name) => {
        state[name] = state[name].filter((item) => item.assignmentId !== assignmentId);
      });
      emit("deleteAssignment");
      return true;
    },
  });
}

export function archiveAssignment(assignmentId, archived = true) {
  const assignment = assignmentRecord(assignmentId);
  if (!assignment) return false;
  assignment.archived = archived;
  emit("archiveAssignment");
  return true;
}

export function completeAssignment(assignmentId) {
  return protectedMutation({
    key: `assignment:complete:${assignmentId || "missing"}`,
    label: "標記整份作業完成",
    type: "assignment-complete-failed",
    location: "作業詳情",
    blockedAction: "標記整份作業完成",
    reason: assignmentRecord(assignmentId) ? "完成狀態更新期間發生中斷" : "這份作業已不存在",
    recommendation: "返回作業列表確認狀態後再試一次。",
    execute: () => {
      const assignment = assignmentRecord(assignmentId);
      if (!assignment || assignment.completedAt) return Boolean(assignment);
      assignment.completedAt = currentLocalDateTime();
      assignment.manualInProgress = false;
      emit("completeAssignment");
      return true;
    },
  });
}

export function reopenAssignment(assignmentId) {
  return protectedMutation({
    key: `assignment:reopen:${assignmentId || "missing"}`,
    label: "重新開啟作業",
    type: "assignment-reopen-failed",
    location: "已完成作業",
    blockedAction: "重新開啟作業",
    reason: assignmentRecord(assignmentId) ? "作業狀態更新期間發生中斷" : "這份作業已不存在",
    recommendation: "重新整理已完成作業列表後再試一次。",
    execute: () => {
      const assignment = assignmentRecord(assignmentId);
      if (!assignment) return false;
      assignment.completedAt = null;
      assignment.manualInProgress = false;
      emit("reopenAssignment");
      return true;
    },
  });
}

export function completeTask(assignmentId, taskId) {
  return setTaskCompletion(assignmentId, taskId, true);
}

export function undoTask(assignmentId, taskId) {
  return setTaskCompletion(assignmentId, taskId, false);
}

function setTaskCompletion(assignmentId, taskId, done) {
  const task = state.tasks.find((item) => item.id === taskId && item.assignmentId === assignmentId);
  if (!task || task.done === done) return Boolean(task);
  task.done = done;
  syncCompletionStatus(assignmentId);
  emit(done ? "completeTask" : "undoTask");
  return true;
}

export function toggleSubtask(assignmentId, taskId, forceValue) {
  const task = state.tasks.find((item) => item.id === taskId && item.assignmentId === assignmentId);
  if (!task) return null;
  setTaskCompletion(assignmentId, taskId, forceValue ?? !task.done);
  return clone(task);
}

export function toggleDelivery(assignmentId, deliveryId, forceValue) {
  const item = state.deliverables.find(
    (delivery) => delivery.id === deliveryId && delivery.assignmentId === assignmentId,
  );
  if (!item) return false;
  item.done = forceValue ?? !item.done;
  syncCompletionStatus(assignmentId);
  emit(item.done ? "completeDeliverable" : "undoDeliverable");
  return true;
}

export function updateSubtask(assignmentId, taskId, updates) {
  const task = state.tasks.find((item) => item.id === taskId && item.assignmentId === assignmentId);
  if (!task) return false;
  Object.assign(task, updates, { title: String(updates.title ?? task.title).trim() });
  emit("updateTask");
  return true;
}

export function removeSubtask(assignmentId, taskId) {
  const assignment = assignmentRecord(assignmentId);
  if (!assignment) return false;
  const before = state.tasks.length;
  state.tasks = state.tasks.filter((task) => !(task.id === taskId && task.assignmentId === assignmentId));
  if (state.tasks.length === before) return false;
  if (assignment.nextStepId === taskId) {
    assignment.nextStepId = ordered(state.tasks, assignmentId).find((task) => !task.done)?.id ?? "";
  }
  syncCompletionStatus(assignmentId);
  emit("deleteTask");
  return true;
}

export function removeDeliverable(assignmentId, deliveryId) {
  const before = state.deliverables.length;
  state.deliverables = state.deliverables.filter(
    (item) => !(item.id === deliveryId && item.assignmentId === assignmentId),
  );
  if (state.deliverables.length === before) return false;
  syncCompletionStatus(assignmentId);
  emit("deleteDeliverable");
  return true;
}

export function scheduleTask(assignmentId, taskId, dateKey) {
  const task = state.tasks.find((item) => item.id === taskId && item.assignmentId === assignmentId);
  if (!task || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return false;
  task.scheduledDate = dateKey;
  emit("scheduleTask");
  return true;
}

export function unscheduleTask(assignmentId, taskId) {
  const task = state.tasks.find((item) => item.id === taskId && item.assignmentId === assignmentId);
  if (!task) return false;
  task.scheduledDate = null;
  emit("unscheduleTask");
  return true;
}

export function setNextTask(assignmentId, taskId) {
  const assignment = assignmentRecord(assignmentId);
  const task = state.tasks.find((item) => item.id === taskId && item.assignmentId === assignmentId);
  if (!assignment || !task) return false;
  assignment.nextStepId = taskId;
  emit("setNextTask");
  return true;
}

export const setNextStep = setNextTask;
export const addToToday = (assignmentId, taskId) => scheduleTask(assignmentId, taskId, todayKey());
export const removeFromToday = unscheduleTask;

export function createCourse(values) {
  return protectedMutation({
    key: "course:create",
    label: "建立課程",
    type: "course-create-failed",
    location: "新增課程",
    blockedAction: "建立課程",
    reason: "課程名稱空白或建立期間發生中斷",
    recommendation: "目前輸入會保留；確認課程名稱後再試一次。",
    failureValue: null,
    failWhen: (value) => !value,
    execute: () => {
      const name = String(values.name ?? "").trim();
      if (!name) return null;
      const course = {
        id: values.id || uid("course"),
        name,
        teacher: String(values.teacher ?? "").trim() || "尚未設定老師",
        color: values.color ?? "blue",
      };
      state.courses.push(course);
      emit("createCourse");
      return course.id;
    },
  });
}

export function updateCourse(courseId, values) {
  return protectedMutation({
    key: `course:update:${courseId || "missing"}`,
    label: "儲存課程",
    type: "course-update-failed",
    location: "課程 → 編輯",
    blockedAction: "儲存課程修改",
    reason: getCourse(courseId) ? "課程更新期間發生中斷" : "這門課程已不存在",
    recommendation: "目前輸入會保留；返回課程列表確認後再試一次。",
    execute: () => {
      const course = getCourse(courseId);
      if (!course) return false;
      Object.assign(course, {
        name: String(values.name ?? course.name).trim(),
        teacher: String(values.teacher ?? course.teacher).trim(),
        color: values.color ?? course.color,
      });
      emit("updateCourse");
      return true;
    },
  });
}

export function deleteCourse(courseId) {
  return protectedMutation({
    key: `course:delete:${courseId || "missing"}`,
    label: "刪除課程",
    type: "course-delete-failed",
    location: "課程詳情",
    blockedAction: "刪除課程",
    reason: "課程仍有作業，或刪除期間發生中斷",
    recommendation: "先移動或刪除課程內的作業，再重新刪除課程。",
    failureValue: { ok: false, reason: "課程無法刪除，請確認課程是否仍有作業。" },
    failWhen: () => false,
    execute: () => {
      const count = state.assignments.filter((assignment) => assignment.courseId === courseId).length;
      if (count) return { ok: false, reason: `這門課仍有 ${count} 份作業，請先移動或刪除作業。` };
      if (!getCourse(courseId)) return { ok: false, reason: "這門課程已不存在。" };
      state.courses = state.courses.filter((course) => course.id !== courseId);
      emit("deleteCourse");
      return { ok: true };
    },
  });
}

export const saveCourse = createCourse;

export function updatePreferences(updates) {
  return protectedMutation({
    key: "preferences:update",
    label: "儲存偏好",
    type: "preferences-write-failed",
    location: "設定",
    blockedAction: "保存顯示與操作偏好",
    reason: "Safari 無法寫入偏好，或偏好格式不正確",
    recommendation: "目前畫面設定仍可使用；確認 Safari 網站儲存後再試一次。",
    failureValue: clone(state.preferences),
    failWhen: () => false,
    execute: () => {
      state.preferences = { ...state.preferences, ...updates };
      Object.assign(state.preferences, savePreferences(state.preferences));
      emit("updatePreferences");
      return clone(state.preferences);
    },
  });
}

export function toggleCoursePin(courseId) {
  if (!getCourse(courseId)) return false;
  const pinned = new Set(state.preferences.pinnedCourseIds ?? []);
  if (pinned.has(courseId)) pinned.delete(courseId);
  else pinned.add(courseId);
  updatePreferences({ pinnedCourseIds: [...pinned] });
  return pinned.has(courseId);
}

export function setCourseViewMode(viewMode) {
  if (!["detailed", "compact"].includes(viewMode)) return false;
  updatePreferences({ courseViewMode: viewMode });
  return true;
}

function courseMetrics(assignments = []) {
  const distances = assignments
    .map((assignment) => assignment.dueDistance)
    .filter(Number.isFinite);
  const progressValues = assignments
    .map((assignment) => assignment.progress)
    .filter(Number.isFinite);
  const nearest = [...assignments].sort((a, b) =>
    compareDueDate(a, b) || compareAssignmentStable(a, b),
  )[0] ?? null;
  const averageProgress = progressValues.length
    ? Math.round(progressValues.reduce((sum, value) => sum + value, 0) / progressValues.length)
    : null;
  return {
    assignments,
    nearest,
    overdue: distances.filter((distance) => distance < 0).length,
    dueToday: distances.filter((distance) => distance === 0).length,
    dueTomorrow: distances.filter((distance) => distance === 1).length,
    dueSoon: distances.filter((distance) => distance >= 2 && distance <= 3).length,
    highPriority: assignments.filter((assignment) => assignment.priority === "高").length,
    nearestDistance: distances.length ? Math.min(...distances) : Number.POSITIVE_INFINITY,
    averageProgress,
    averageRemaining: averageProgress === null ? 100 : 100 - averageProgress,
  };
}

function courseRiskSummary(metrics, sort) {
  if (!metrics.assignments.length) return "目前沒有未完成作業";
  if (sort === "最近到期") {
    return metrics.nearest
      ? dueLabel(metrics.nearest.dueAt, metrics.nearest.status)
      : "未設定截止";
  }
  if (sort === "未完成最多") return `${metrics.assignments.length} 份未完成`;
  if (sort === "高優先度最多") return `${metrics.highPriority} 份高優先`;
  if (sort === "進度最落後") {
    return metrics.averageProgress === null
      ? "進度未設定"
      : `平均 ${metrics.averageProgress}%`;
  }
  if (sort === "課程名稱") {
    return metrics.nearest
      ? dueLabel(metrics.nearest.dueAt, metrics.nearest.status)
      : "未設定截止";
  }
  if (metrics.overdue) return `逾期 ${metrics.overdue} 份`;
  if (metrics.dueToday) return "今天到期";
  if (metrics.dueTomorrow) return "明天到期";
  if (metrics.highPriority) return `${metrics.highPriority} 份高優先`;
  return metrics.averageProgress === null
    ? `${metrics.assignments.length} 份未完成`
    : `平均進度 ${metrics.averageProgress}%`;
}

function compareCourseMetrics(a, b, sort) {
  if (sort === "最近到期") {
    return a.metrics.nearestDistance - b.metrics.nearestDistance;
  }
  if (sort === "未完成最多") {
    return b.metrics.assignments.length - a.metrics.assignments.length;
  }
  if (sort === "高優先度最多") {
    return b.metrics.highPriority - a.metrics.highPriority;
  }
  if (sort === "進度最落後") {
    return b.metrics.averageRemaining - a.metrics.averageRemaining;
  }
  if (sort === "課程名稱") return a.course.name.localeCompare(b.course.name, "zh-Hant");
  return (
    b.metrics.overdue - a.metrics.overdue
    || b.metrics.dueToday - a.metrics.dueToday
    || b.metrics.dueTomorrow - a.metrics.dueTomorrow
    || b.metrics.dueSoon - a.metrics.dueSoon
    || b.metrics.highPriority - a.metrics.highPriority
    || b.metrics.assignments.length - a.metrics.assignments.length
    || b.metrics.averageRemaining - a.metrics.averageRemaining
  );
}

export function selectSortedCourses(sort = state.preferences.courseSort ?? "最需要處理") {
  const pinned = new Set(state.preferences.pinnedCourseIds ?? []);
  const assignmentsByCourse = new Map(
    state.courses.map((course) => [course.id, []]),
  );
  selectAssignments()
    .filter((assignment) => assignment.status !== "已完成")
    .forEach((assignment) => {
      assignmentsByCourse.get(assignment.courseId)?.push(assignment);
    });
  return state.courses
    .map((course) => ({
      course,
      metrics: courseMetrics(assignmentsByCourse.get(course.id)),
    }))
    .sort((a, b) => {
      const pinDifference = Number(pinned.has(b.course.id)) - Number(pinned.has(a.course.id));
      if (pinDifference) return pinDifference;
      const emptyDifference =
        Number(a.metrics.assignments.length === 0) - Number(b.metrics.assignments.length === 0);
      if (emptyDifference) return emptyDifference;
      return compareCourseMetrics(a, b, sort)
        || a.course.name.localeCompare(b.course.name, "zh-Hant");
    })
    .map(({ course, metrics }) => ({
      ...course,
      metrics,
      pinned: pinned.has(course.id),
      riskSummary: courseRiskSummary(metrics, sort),
    }));
}

export function selectCompletedAssignments() {
  return selectAssignments()
    .filter((assignment) => assignment.status === "已完成")
    .sort((a, b) => String(b.completedAt).localeCompare(String(a.completedAt)));
}

export function updateSetting(key, value) {
  if (!(key in state.preferences)) return;
  updatePreferences({ [key]: value });
}

export function updateUi(section, updates) {
  state.ui[section] = { ...(state.ui[section] ?? {}), ...updates };
  emit("updateUi");
}

export function clearAllData() {
  state.courses = [];
  state.assignments = [];
  state.tasks = [];
  state.deliverables = [];
  state.requirements = [];
  state.gradingCriteria = [];
  state.resources = [];
  emit("clearAllData");
}

export function restoreDemoData() {
  const preferences = clone(state.preferences);
  state = clone(initialSnapshot);
  state.preferences = preferences;
  state.ui.assignmentList = defaultAssignmentListUi(preferences);
  emit("restoreDemoData");
}

export function exportSnapshot() {
  return clone(state);
}

export function importSnapshot(snapshot) {
  const result = protectedMutation({
    key: "data:import",
    label: "匯入備份",
    type: "import-failed",
    location: "設定 → 資料",
    blockedAction: "匯入示範備份",
    reason: "備份格式不正確或讀取期間發生中斷",
    recommendation: "原本資料已保留；請重新選擇有效的 Flowday JSON 備份。",
    execute: () => {
      if (!snapshot || !Array.isArray(snapshot.courses) || !Array.isArray(snapshot.assignments)) {
        throw new Error("備份格式不正確");
      }
      if (Array.isArray(snapshot.tasks)) {
        const preferences = {
          ...clone(initialSettings),
          ...normalizePreferences({
            ...clone(initialSettings),
            ...(snapshot.preferences ?? snapshot.settings ?? {}),
          }),
        };
        state = {
          ...clone(initialSnapshot),
          ...clone(snapshot),
          preferences,
          ui: {
            ...clone(initialSnapshot.ui),
            assignmentList: defaultAssignmentListUi(preferences),
          },
        };
      } else {
        state = normalizeAssignmentData(
          snapshot.courses,
          snapshot.assignments,
          snapshot.preferences ?? snapshot.settings ?? initialSettings,
        );
      }
      emit("importSnapshot");
      return true;
    },
  });
  if (!result) throw new Error("備份無法匯入");
  return true;
}

export function rescheduleAssignment(assignmentId, dueAt) {
  return updateAssignment(assignmentId, { dueAt });
}

// 第一階段舊表單的相容入口；新程式應使用 createAssignment / updateAssignment。
export function saveAssignment(values, assignmentId = null) {
  const normalized = {
    ...values,
    subtasks: values.subtasks ?? [],
    deliverables: values.deliverables ?? [],
    teacherRequirements: values.teacherRequirements ?? [],
    gradingCriteria: values.gradingCriteria ?? [],
    resources: values.resources ?? (values.resourceUrl
      ? [{ title: "作業資源", url: values.resourceUrl }]
      : []),
  };
  if (assignmentId) {
    updateAssignment(assignmentId, normalized);
    return assignmentId;
  }
  return createAssignment(normalized);
}
