import { showToast } from "../components/feedback.js";
import { runOperation } from "../diagnostics/operations.js";
import {
  assignmentActionRecord,
  executeAssignmentAction,
} from "../assignments/action-service.js";
import { buildAssignmentShareText } from "../assignments/action-domain.js";
import { pendingDeliverables } from "../assignments/delivery-domain.js";
import { flowdayRuntime } from "../platform/runtime.js";
import { navigate } from "../router.js";
import { getAssignment, getCourse } from "../state.js";
import { formatLocalDate, todayKey, tomorrowKey } from "../utils/date.js";
import { html, qs, raw } from "../utils/dom.js";
import { closeSheet, openConfirm, openSheet } from "./sheet.js";

const ACTION_LABELS = Object.freeze({
  pin: "置頂",
  unpin: "取消置頂",
  favorite: "收藏",
  unfavorite: "取消收藏",
  "mark-draft": "存為草稿",
  "publish-draft": "發布草稿",
  "add-today": "加入今天",
  postpone: "延期",
  complete: "標記完成",
  reopen: "重新開啟",
  "set-priority": "調整優先度",
  copy: "複製作業",
  trash: "移到垃圾桶",
  restore: "從垃圾桶復原",
});

const HISTORY_LABELS = Object.freeze({
  pin: "置頂作業",
  unpin: "取消置頂",
  "toggle-pin": "切換置頂",
  favorite: "收藏作業",
  unfavorite: "取消收藏",
  "toggle-favorite": "切換收藏",
  "mark-draft": "存為草稿",
  "publish-draft": "發布草稿",
  "add-today": "加入今天",
  postpone: "延後截止",
  complete: "完成作業",
  reopen: "恢復作業",
  "set-priority": "調整優先度",
  copy: "複製作業",
  trash: "移到垃圾桶",
  restore: "從垃圾桶復原",
});

function repository() {
  const current = flowdayRuntime()?.repository;
  if (!current) throw new Error("本機資料尚未準備完成");
  return current;
}

function canonicalMetadata(assignmentId, { includeDeleted = false } = {}) {
  const record = assignmentActionRecord(repository(), assignmentId, { includeDeleted });
  const actions = record.thing.legacy_payload?.assignment_actions ?? {};
  return {
    record,
    pinned: Boolean(record.thing.pinned),
    favorite: Boolean(actions.favorite),
    draft: Boolean(actions.is_draft),
    history: Array.isArray(actions.action_history) ? actions.action_history : [],
  };
}

function setSheetPending(sheet, pending) {
  const scope = sheet?.parentElement ?? sheet;
  scope?.querySelectorAll("button, input, select").forEach((control) => {
    control.disabled = pending;
  });
  sheet?.setAttribute("aria-busy", String(pending));
}

async function runAssignmentAction({
  assignmentIds,
  action,
  options = {},
  sheet = null,
  location = "作業",
  onChanged = null,
  closeAfter = true,
}) {
  const ids = [...new Set(assignmentIds)].filter(Boolean);
  const operationId = crypto.randomUUID();
  setSheetPending(sheet, true);
  const result = await runOperation({
    key: `assignment-action:${action}:${ids.slice().sort().join(":")}`,
    label: ACTION_LABELS[action] ?? "更新作業",
    location,
    blockedAction: `${ACTION_LABELS[action] ?? "更新"}${ids.length > 1 ? ` ${ids.length} 份作業` : "作業"}`,
    reason: "作業操作目前無法安全寫入本機資料庫",
    recommendation: "原本資料與輸入仍保留；請稍後再試一次。",
    timeoutMs: 12_000,
    routeSensitive: false,
    retry: () => executeAssignmentAction(repository(), {
      assignmentIds: ids,
      action,
      operationId,
      ...options,
    }),
    execute: () => executeAssignmentAction(repository(), {
      assignmentIds: ids,
      action,
      operationId,
      ...options,
    }),
  });
  setSheetPending(sheet, false);
  if (!result.ok) return result;

  const finish = () => {
    onChanged?.(result.value);
    showToast(ids.length > 1
      ? `已更新 ${ids.length} 份作業`
      : `${ACTION_LABELS[action] ?? "作業已更新"}`);
  };
  if (closeAfter) closeSheet(finish);
  else finish();
  return result;
}

function historyMarkup(history) {
  const rows = history.slice(-10).reverse();
  if (!rows.length) {
    return raw(html`<p class="section-empty">尚無進階操作紀錄。</p>`);
  }
  return raw(html`
    <ol class="assignment-history-list">
      ${rows.map((entry) => {
        const date = Number.isNaN(Date.parse(entry.at))
          ? "時間未記錄"
          : new Date(entry.at).toLocaleString("zh-TW", {
              month: "numeric",
              day: "numeric",
              hour: "2-digit",
              minute: "2-digit",
            });
        return raw(html`
          <li>
            <span>${entry.label || HISTORY_LABELS[entry.type] || "更新作業"}</span>
            <time datetime="${entry.at || ""}">${date}</time>
          </li>
        `);
      })}
    </ol>
  `);
}

function openHistory(assignmentId) {
  const assignment = getAssignment(assignmentId);
  const metadata = canonicalMetadata(assignmentId, { includeDeleted: true });
  openSheet({
    title: "作業歷史",
    body: html`
      <div class="assignment-action-summary">
        <strong>${assignment?.title ?? metadata.record.thing.title}</strong>
        <span>資料版本 ${metadata.record.thing.revision}</span>
      </div>
      ${historyMarkup(metadata.history)}
      <p class="prototype-note">這裡只保存操作名稱與時間，不會複製公告或私人內容。</p>
    `,
  });
}

function openPostponeSheet({ assignmentIds, onChanged, sourceTitle = "作業" }) {
  const first = canonicalMetadata(assignmentIds[0]).record.thing;
  const minimum = todayKey();
  const initialDate = first.due_date && first.due_date >= minimum
    ? first.due_date
    : tomorrowKey();
  const sheet = openSheet({
    title: assignmentIds.length > 1 ? `延期 ${assignmentIds.length} 份作業` : "延後截止",
    body: html`
      <div class="form-grid assignment-action-form">
        <p class="prototype-note">${sourceTitle}的提醒會跟著新截止時間重新安排。</p>
        <label class="field">
          <span class="field-label">新截止日期</span>
          <input type="date" min="${minimum}" value="${initialDate}" data-postpone-date />
        </label>
        <label class="field">
          <span class="field-label">截止時間（可留空）</span>
          <input type="time" value="${first.due_time?.slice(0, 5) ?? ""}" data-postpone-time />
        </label>
      </div>
    `,
    footer: html`
      <button class="button secondary" type="button" data-action-cancel>取消</button>
      <button class="button primary" type="button" data-action-confirm>儲存新日期</button>
    `,
  });
  const layer = sheet.parentElement;
  qs("[data-action-cancel]", layer).addEventListener("click", () => closeSheet());
  qs("[data-action-confirm]", layer).addEventListener("click", () => {
    const dueDate = qs("[data-postpone-date]", sheet).value;
    const dueTime = qs("[data-postpone-time]", sheet).value || null;
    runAssignmentAction({
      assignmentIds,
      action: "postpone",
      options: { dueDate, dueTime },
      sheet,
      location: "作業 → 延後截止",
      onChanged,
    });
  });
}

function openPrioritySheet({ assignmentIds, onChanged }) {
  const priorities = [
    ["critical", "最高"],
    ["high", "高"],
    ["normal", "一般"],
    ["low", "低"],
  ];
  const sheet = openSheet({
    title: "調整優先度",
    body: html`
      <div class="option-list" role="listbox" aria-label="作業優先度">
        ${priorities.map(([value, label]) => raw(html`
          <button class="option-row" type="button" role="option" data-priority="${value}">
            <span>${label}</span>
            <span aria-hidden="true">›</span>
          </button>
        `))}
      </div>
    `,
  });
  sheet.querySelectorAll("[data-priority]").forEach((button) => {
    button.addEventListener("click", () => runAssignmentAction({
      assignmentIds,
      action: "set-priority",
      options: { priority: button.dataset.priority },
      sheet,
      location: "作業 → 優先度",
      onChanged,
    }));
  });
}

async function copyShareText(text) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return true;
  }
  return false;
}

function openSharePreview(assignmentId) {
  const assignment = getAssignment(assignmentId);
  const record = assignmentActionRecord(repository(), assignmentId);
  const course = getCourse(assignment?.courseId);
  const shareText = buildAssignmentShareText(record, { courseName: course?.name ?? "" });
  const sheet = openSheet({
    title: "分享作業",
    body: html`
      <p class="prototype-note">只會分享下列作業欄位，不包含帳號、公告原文或其他私人資料。</p>
      <textarea class="share-preview-text" readonly data-share-text aria-label="即將分享的作業內容">${shareText}</textarea>
    `,
    footer: html`
      <button class="button secondary" type="button" data-copy-share>複製文字</button>
      ${typeof navigator.share === "function"
        ? raw(html`<button class="button primary" type="button" data-native-share>開啟分享</button>`)
        : ""}
    `,
  });
  const textarea = qs("[data-share-text]", sheet);
  qs("[data-copy-share]", sheet.parentElement).addEventListener("click", async (event) => {
    try {
      const copied = await copyShareText(shareText);
      if (!copied) {
        textarea.focus();
        textarea.select();
        showToast("請長按已選取的文字並選擇複製");
        return;
      }
      showToast("已複製作業內容");
    } catch {
      textarea.focus();
      textarea.select();
      showToast("無法自動複製，已替你選取文字");
    }
  });
  qs("[data-native-share]", sheet.parentElement)?.addEventListener("click", async () => {
    try {
      await navigator.share({ title: assignment?.title ?? "Flowday 作業", text: shareText });
    } catch (error) {
      if (error?.name !== "AbortError") {
        textarea.focus();
        textarea.select();
        showToast("分享未完成，可改用複製文字");
      }
    }
  });
}

function confirmTrash({ assignmentIds, title, onChanged }) {
  openConfirm({
    title: assignmentIds.length > 1
      ? `將 ${assignmentIds.length} 份作業移到垃圾桶？`
      : `將「${title}」移到垃圾桶？`,
    message: "作業、子任務與交付項目會一起保留在垃圾桶，可從設定復原。",
    confirmLabel: "移到垃圾桶",
    danger: true,
    onConfirm: () => runAssignmentAction({
      assignmentIds,
      action: "trash",
      location: "作業 → 垃圾桶",
      onChanged,
      closeAfter: false,
    }),
  });
}

export function incompleteDeliverySummary(assignmentIds = []) {
  const rows = assignmentIds
    .map((assignmentId) => getAssignment(assignmentId))
    .filter(Boolean)
    .map((assignment) => ({
      id: assignment.id,
      title: assignment.title,
      pending: pendingDeliverables(assignment),
    }))
    .filter((row) => row.pending.length);
  return Object.freeze({
    assignmentCount: rows.length,
    itemCount: rows.reduce((total, row) => total + row.pending.length, 0),
    rows: Object.freeze(rows),
  });
}

function confirmIncompleteDeliveryCompletion({ assignmentIds, onChanged }) {
  const summary = incompleteDeliverySummary(assignmentIds);
  if (!summary.itemCount) return false;
  const examples = summary.rows
    .slice(0, 2)
    .map((row) => `${row.title}（${row.pending.length} 項）`)
    .join("、");
  openConfirm({
    title: `仍有 ${summary.itemCount} 項交付內容未完成`,
    message: `${examples}${summary.rows.length > 2 ? `等 ${summary.rows.length} 份作業` : ""}。Flowday 會保留未勾選項目；你仍可明確確認整份作業完成。`,
    confirmLabel: "仍要標記完成",
    cancelLabel: "返回檢查",
    onConfirm: () => runAssignmentAction({
      assignmentIds,
      action: "complete",
      options: { allowIncompleteDeliverables: true },
      location: assignmentIds.length > 1 ? "作業 → 批次完成" : "作業 → 標記完成",
      onChanged,
      closeAfter: false,
    }),
  });
  return true;
}

export function openAssignmentQuickAction({
  assignmentId,
  action,
  onChanged = null,
} = {}) {
  const assignment = getAssignment(assignmentId);
  if (!assignment) {
    showToast("找不到這份作業，請返回列表重新選擇");
    return null;
  }
  if (action === "add-today") {
    return runAssignmentAction({
      assignmentIds: [assignmentId],
      action,
      options: { today: todayKey() },
      location: `本週 → ${assignment.title}`,
      onChanged,
      closeAfter: false,
    });
  }
  if (action === "postpone") {
    return openPostponeSheet({
      assignmentIds: [assignmentId],
      onChanged,
      sourceTitle: assignment.title,
    });
  }
  if (action === "complete") {
    if (incompleteDeliverySummary([assignmentId]).itemCount) {
      confirmIncompleteDeliveryCompletion({
        assignmentIds: [assignmentId],
        onChanged,
      });
      return null;
    }
    return openConfirm({
      title: `將「${assignment.title}」標記完成？`,
      message: "完成後會移到已完成作業，原本內容仍會保留。",
      confirmLabel: "標記完成",
      onConfirm: () => runAssignmentAction({
        assignmentIds: [assignmentId],
        action,
        location: `本週 → ${assignment.title}`,
        onChanged,
        closeAfter: false,
      }),
    });
  }
  showToast("這個本週快速操作目前不支援");
  return null;
}

export function openAssignmentActions({ assignmentId, onChanged = null } = {}) {
  const assignment = getAssignment(assignmentId);
  if (!assignment) {
    showToast("找不到這份作業，請返回列表重新選擇");
    return null;
  }
  const metadata = canonicalMetadata(assignmentId);
  const completed = metadata.record.thing.status === "completed";
  const sheet = openSheet({
    title: "作業操作",
    body: html`
      <div class="assignment-action-summary">
        <strong>${assignment.title}</strong>
        <span>${getCourse(assignment.courseId)?.name ?? "未分類課程"}</span>
      </div>
      <div class="option-list assignment-action-list">
        <button class="option-row" type="button" data-ui-action="edit">編輯作業</button>
        <button class="option-row" type="button" data-ui-action="project">專案與子任務</button>
        <button class="option-row" type="button" data-domain-action="${metadata.pinned ? "unpin" : "pin"}">${metadata.pinned ? "取消置頂" : "置頂"}</button>
        <button class="option-row" type="button" data-domain-action="${metadata.favorite ? "unfavorite" : "favorite"}">${metadata.favorite ? "取消收藏" : "收藏"}</button>
        ${completed ? "" : raw(html`
          <button class="option-row" type="button" data-domain-action="add-today">加入今天</button>
          <button class="option-row" type="button" data-ui-action="postpone">延後截止</button>
          <button class="option-row" type="button" data-ui-action="priority">調整優先度</button>
          <button class="option-row" type="button" data-domain-action="${metadata.draft ? "publish-draft" : "mark-draft"}">${metadata.draft ? "發布草稿" : "存為草稿"}</button>
        `)}
        <button class="option-row" type="button" data-domain-action="copy">複製作業</button>
        <button class="option-row" type="button" data-ui-action="share">分享安全摘要</button>
        <button class="option-row" type="button" data-ui-action="history">查看操作歷史</button>
        <button class="option-row" type="button" data-domain-action="${completed ? "reopen" : "complete"}">${completed ? "重新開啟" : "標記完成"}</button>
        <button class="option-row danger-text" type="button" data-ui-action="trash">移到垃圾桶</button>
      </div>
    `,
  });

  sheet.querySelectorAll("[data-domain-action]").forEach((button) => {
    button.addEventListener("click", async () => {
      const action = button.dataset.domainAction;
      if (action === "complete" && incompleteDeliverySummary([assignmentId]).itemCount) {
        closeSheet(() => confirmIncompleteDeliveryCompletion({
          assignmentIds: [assignmentId],
          onChanged,
        }));
        return;
      }
      const result = await runAssignmentAction({
        assignmentIds: [assignmentId],
        action,
        options: action === "add-today" ? { today: todayKey() } : {},
        sheet,
        location: `作業 → ${assignment.title}`,
        onChanged,
        closeAfter: action !== "copy",
      });
      if (result.ok && action === "copy") {
        const copiedId = result.value?.targetThingId;
        closeSheet(() => {
          if (copiedId) navigate(`/assignments/${copiedId}`);
        });
      }
    });
  });
  sheet.querySelectorAll("[data-ui-action]").forEach((button) => {
    button.addEventListener("click", () => {
      const action = button.dataset.uiAction;
      if (action === "edit") closeSheet(() => navigate(`/assignments/${assignmentId}/edit`));
      if (action === "project") closeSheet(() => navigate(`/assignments/${assignmentId}/project`));
      if (action === "postpone") closeSheet(() => openPostponeSheet({
        assignmentIds: [assignmentId],
        onChanged,
        sourceTitle: assignment.title,
      }));
      if (action === "priority") closeSheet(() => openPrioritySheet({
        assignmentIds: [assignmentId],
        onChanged,
      }));
      if (action === "share") closeSheet(() => openSharePreview(assignmentId));
      if (action === "history") closeSheet(() => openHistory(assignmentId));
      if (action === "trash") closeSheet(() => confirmTrash({
        assignmentIds: [assignmentId],
        title: assignment.title,
        onChanged,
      }));
    });
  });
  return sheet;
}

export function openBatchAssignmentActions({ assignments = [], onChanged = null } = {}) {
  const candidates = assignments.filter((assignment) => assignment && assignment.status !== "已完成");
  if (!candidates.length) {
    showToast("目前沒有可批次操作的作業");
    return null;
  }
  const sheet = openSheet({
    title: "批次操作",
    className: "assignment-batch-sheet",
    body: html`
      <p class="prototype-note">先選取作業，再選擇一個操作。所有變更會以單一交易寫入。</p>
      <div class="batch-selection-toolbar">
        <span data-batch-count>已選 0 份</span>
        <button class="text-button" type="button" data-batch-all>全選</button>
      </div>
      <div class="batch-assignment-list" aria-label="選取要操作的作業">
        ${candidates.map((assignment) => raw(html`
          <label class="batch-assignment-row">
            <input type="checkbox" value="${assignment.id}" data-batch-assignment />
            <span>
              <strong>${assignment.title}</strong>
              <small>${getCourse(assignment.courseId)?.name ?? "未分類課程"}</small>
            </span>
          </label>
        `))}
      </div>
      <div class="batch-action-grid" aria-label="批次操作">
        <button class="button secondary" type="button" data-batch-action="add-today" disabled>加入今天</button>
        <button class="button secondary" type="button" data-batch-ui="postpone" disabled>延期</button>
        <button class="button secondary" type="button" data-batch-action="pin" disabled>置頂</button>
        <button class="button secondary" type="button" data-batch-ui="priority" disabled>優先度</button>
        <button class="button secondary" type="button" data-batch-action="complete" disabled>標記完成</button>
        <button class="button ghost danger-text" type="button" data-batch-ui="trash" disabled>移到垃圾桶</button>
      </div>
    `,
  });
  const checkboxes = [...sheet.querySelectorAll("[data-batch-assignment]")];
  const selectedIds = () => checkboxes.filter((input) => input.checked).map((input) => input.value);
  const updateSelection = () => {
    const selected = selectedIds();
    qs("[data-batch-count]", sheet).textContent = `已選 ${selected.length} 份`;
    sheet.querySelectorAll("[data-batch-action], [data-batch-ui]").forEach((button) => {
      button.disabled = !selected.length;
    });
    qs("[data-batch-all]", sheet).textContent = selected.length === checkboxes.length ? "取消全選" : "全選";
  };
  checkboxes.forEach((input) => input.addEventListener("change", updateSelection));
  qs("[data-batch-all]", sheet).addEventListener("click", () => {
    const check = selectedIds().length !== checkboxes.length;
    checkboxes.forEach((input) => { input.checked = check; });
    updateSelection();
  });
  sheet.querySelectorAll("[data-batch-action]").forEach((button) => {
    button.addEventListener("click", () => {
      const assignmentIds = selectedIds();
      const action = button.dataset.batchAction;
      if (action === "complete" && incompleteDeliverySummary(assignmentIds).itemCount) {
        closeSheet(() => confirmIncompleteDeliveryCompletion({ assignmentIds, onChanged }));
        return;
      }
      runAssignmentAction({
        assignmentIds,
        action,
        options: action === "add-today" ? { today: todayKey() } : {},
        sheet,
        location: "作業 → 批次操作",
        onChanged,
      });
    });
  });
  sheet.querySelectorAll("[data-batch-ui]").forEach((button) => {
    button.addEventListener("click", () => {
      const assignmentIds = selectedIds();
      const action = button.dataset.batchUi;
      if (action === "postpone") closeSheet(() => openPostponeSheet({ assignmentIds, onChanged }));
      if (action === "priority") closeSheet(() => openPrioritySheet({ assignmentIds, onChanged }));
      if (action === "trash") closeSheet(() => confirmTrash({ assignmentIds, title: "", onChanged }));
    });
  });
  return sheet;
}

export function assignmentActionSummary(assignmentId) {
  const metadata = canonicalMetadata(assignmentId, { includeDeleted: true });
  return Object.freeze({
    assignmentId,
    pinned: metadata.pinned,
    favorite: metadata.favorite,
    draft: metadata.draft,
    dueLabel: metadata.record.thing.due_date
      ? formatLocalDate(metadata.record.thing.due_date)
      : "未設定截止",
    historyCount: metadata.history.length,
  });
}
