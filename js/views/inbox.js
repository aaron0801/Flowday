import { showToast } from "../components/feedback.js";
import { icon } from "../components/icons.js";
import { backHeader } from "../components/ui.js";
import { executeTransactionPlan } from "../data/transaction-plans.js";
import { runOperation, withPendingButton } from "../diagnostics/operations.js";
import {
  buildInboxCreatePlan,
  buildInboxDeletePlan,
  buildInboxHandledPlan,
  buildInboxMergePlan,
  buildInboxParsePlan,
  buildInboxUpdatePlan,
  INBOX_IMAGE_CAPABILITY,
  INBOX_SOURCE_LIMIT,
} from "../inbox/actions.js";
import { buildInboxConversionPlan } from "../inbox/conversion-plan.js";
import { closeSheet, openConfirm, openSheet } from "../modals/sheet.js";
import { openCoursePicker } from "../modals/course-picker.js";
import { flowdayRuntime } from "../platform/runtime.js";
import { createQuickAddPreview } from "../quick-add/preview.js";
import { navigate } from "../router.js";
import { getState } from "../state.js";
import { formatDateTime } from "../utils/date.js";
import { html, qs, raw, setHTML } from "../utils/dom.js";

const TARGET_LABELS = Object.freeze({
  assignment: "作業",
  exam: "考試",
  reminder: "提醒",
  "school-event": "校務待辦",
});

const PARSE_STATUS_LABELS = Object.freeze({
  pending: "尚未解析",
  parsing: "解析中",
  review: "待確認",
  failed: "解析失敗",
});

function dataContext() {
  const runtime = flowdayRuntime();
  const state = getState();
  return {
    runtime,
    courses: state.courses ?? [],
    assignments: state.assignments ?? [],
  };
}

export function inboxViewModel(snapshot = {}) {
  const inboxRows = (snapshot.inbox_items ?? []).filter((item) => !item.deleted_at);
  const resolvedThingIds = new Set(inboxRows
    .filter((item) => item.parse_status === "resolved")
    .map((item) => item.thing_id));
  const inboxByThing = new Map(inboxRows
    .filter((item) => !item.deleted_at && item.parse_status !== "resolved")
    .map((item) => [item.thing_id, item]));
  const items = (snapshot.things ?? [])
    .filter((thing) => (
      ["draft", "inbox-item"].includes(thing?.type)
      && !thing.deleted_at
      && thing.status === "inbox"
      && !resolvedThingIds.has(thing.id)
    ))
    .map((thing) => {
      const inboxItem = inboxByThing.get(thing.id) ?? null;
      return Object.freeze({
        thing,
        inboxItem,
        rawContent: String(inboxItem?.raw_content ?? thing.source_text ?? ""),
        parseStatus: inboxItem?.parse_status ?? "pending",
        parseStatusLabel: PARSE_STATUS_LABELS[inboxItem?.parse_status] ?? "尚未解析",
      });
    })
    .sort((left, right) => String(right.thing.updated_at ?? right.thing.created_at ?? "")
      .localeCompare(String(left.thing.updated_at ?? left.thing.created_at ?? ""))
      || String(left.thing.title).localeCompare(String(right.thing.title), "zh-Hant"));
  return Object.freeze({ items: Object.freeze(items) });
}

export function inboxViewMarkup(model) {
  return html`
    <div class="page inbox-page">
      ${backHeader("收件匣", "/more", raw(html`
        <button class="icon-button inbox-add-button" type="button" data-inbox-add aria-label="新增原文">
          ${raw(icon("plus"))}
        </button>
      `))}
      <p class="page-eyebrow inbox-count">${model.items.length} 項待整理</p>
      <p class="page-intro">先保留老師公告、網址或零碎文字，再安全整理成正式事項。原文會保留到操作成功。</p>
      ${model.items.length
        ? raw(html`
            <div class="inbox-selection-bar" aria-live="polite">
              <span data-inbox-selection-count>選取兩筆即可合併</span>
              <button class="button secondary" type="button" data-inbox-merge disabled>合併所選</button>
            </div>
            <div class="inbox-list">
              ${model.items.map(({ thing, rawContent, parseStatusLabel }) => raw(html`
                <article class="inbox-row" data-inbox-card="${thing.id}">
                  <label class="inbox-select-control" aria-label="選取以合併：${thing.title}">
                    <input type="checkbox" value="${thing.id}" data-inbox-select />
                    <span aria-hidden="true"></span>
                  </label>
                  <button
                    class="inbox-row-open"
                    type="button"
                    data-inbox-thing="${thing.id}"
                    aria-label="開啟收件匣內容：${thing.title}，${parseStatusLabel}"
                  >
                    <span class="inbox-row-main">
                      <strong>${thing.title}</strong>
                      ${rawContent ? raw(html`<span>${rawContent}</span>`) : ""}
                    </span>
                    <span class="inbox-row-meta">
                      <small>${parseStatusLabel}</small>
                      <small>${thing.updated_at ? formatDateTime(thing.updated_at) : "剛剛加入"}</small>
                    </span>
                  </button>
                </article>
              `))}
            </div>
          `)
        : raw(html`
            <div class="agenda-inline-empty inbox-inline-empty">
              <span class="agenda-inline-empty-icon" aria-hidden="true">✓</span>
              <span><strong>收件匣已整理完成</strong><small>可先新增老師公告、網址或尚未確認的文字。</small></span>
            </div>
          `)}
    </div>
  `;
}

function routeForTarget(type, id) {
  if (type === "assignment") return `/assignments/${encodeURIComponent(id)}`;
  if (type === "exam") return `/exams/${encodeURIComponent(id)}`;
  return "/calendar";
}

function imageCapabilityMarkup() {
  return raw(html`
    <aside class="inbox-capability-note" role="note">
      <strong>${INBOX_IMAGE_CAPABILITY.title}</strong>
      <span>${INBOX_IMAGE_CAPABILITY.message}</span>
    </aside>
  `);
}

function parseSummaryMarkup(result = null) {
  if (!result) {
    return html`<p class="inbox-parse-empty">尚未解析。原文仍可直接編輯或手動選擇轉換類型。</p>`;
  }
  const warnings = Array.isArray(result.warnings) ? result.warnings : [];
  return html`
    <div class="inbox-parse-summary" role="status">
      <div>
        <strong>${result.title || "尚未辨識名稱"}</strong>
        <span>${TARGET_LABELS[result.targetType] ?? "待確認類型"} · ${result.confidence === "high" ? "已辨識" : "建議確認"}</span>
      </div>
      ${result.date ? raw(html`<p>日期：${result.date}${result.time ? ` ${result.time}` : ""}</p>`) : raw(html`<p>日期：未辨識，不會自行猜測</p>`)}
      ${warnings.length
        ? raw(html`<ul>${warnings.slice(0, 3).map((warning) => raw(html`<li>${warning}</li>`))}</ul>`)
        : ""}
    </div>
  `;
}

async function executeInboxPlan({
  key,
  label,
  blockedAction,
  recommendation,
  plan,
}) {
  const runtime = flowdayRuntime();
  return runOperation({
    key,
    label,
    location: "收件匣",
    blockedAction,
    reason: "目前無法將收件匣變更寫入這台裝置",
    recommendation,
    routeSensitive: false,
    execute: () => executeTransactionPlan(runtime.repository, plan),
  });
}

export function openInboxCreate({ onCreated = null } = {}) {
  let dirty = false;
  let composing = false;
  const closeCreate = () => {
    dirty = false;
    closeSheet();
  };
  const requestClose = () => {
    if (!dirty) return closeCreate();
    openConfirm({
      title: "放棄尚未儲存的原文？",
      message: "目前輸入的文字尚未加入收件匣。",
      confirmLabel: "放棄並離開",
      danger: true,
      cancelLabel: "繼續編輯",
      onConfirm: closeCreate,
    });
    return false;
  };
  const sheet = openSheet({
    title: "新增到收件匣",
    className: "inbox-editor-sheet",
    onRequestClose: requestClose,
    body: html`
      <label class="field">
        <span>標題（選填）</span>
        <input type="text" maxlength="120" data-inbox-new-title autocomplete="off" />
      </label>
      <label class="field">
        <span>原文</span>
        <textarea
          rows="8"
          maxlength="${INBOX_SOURCE_LIMIT}"
          data-inbox-new-source
          placeholder="貼上老師公告、網址或尚未整理的內容"
          autocomplete="off"
          autofocus
        ></textarea>
        <span class="field-hint" data-inbox-new-count>0／${INBOX_SOURCE_LIMIT}</span>
        <span class="field-error" data-inbox-new-error hidden></span>
      </label>
      ${imageCapabilityMarkup()}
    `,
    footer: html`
      <button class="button secondary" type="button" data-inbox-new-cancel>取消</button>
      <button class="button primary" type="button" data-inbox-new-save disabled>加入收件匣</button>
    `,
  });
  const title = qs("[data-inbox-new-title]", sheet);
  const source = qs("[data-inbox-new-source]", sheet);
  const count = qs("[data-inbox-new-count]", sheet);
  const error = qs("[data-inbox-new-error]", sheet);
  const save = qs("[data-inbox-new-save]", sheet.parentElement);
  const sync = () => {
    dirty = Boolean(title.value.trim() || source.value.trim());
    count.textContent = `${source.value.length}／${INBOX_SOURCE_LIMIT}`;
    save.disabled = composing || !source.value.trim();
    error.hidden = true;
  };
  [title, source].forEach((input) => input.addEventListener("input", sync));
  source.addEventListener("compositionstart", () => {
    composing = true;
    sync();
  });
  source.addEventListener("compositionend", () => {
    composing = false;
    sync();
  });
  qs("[data-inbox-new-cancel]", sheet.parentElement).addEventListener("click", requestClose);
  save.addEventListener("click", () => withPendingButton(save, "儲存中…", async () => {
    const runtime = flowdayRuntime();
    if (!runtime?.repository || !runtime.accountId) {
      error.textContent = "本機資料尚未準備完成；原文仍保留在輸入框。";
      error.hidden = false;
      return;
    }
    let plan;
    try {
      plan = buildInboxCreatePlan({
        rawContent: source.value,
        title: title.value,
        accountId: runtime.accountId,
      });
    } catch {
      error.textContent = "請先輸入要保留的原文。";
      error.hidden = false;
      return;
    }
    const result = await executeInboxPlan({
      key: `inbox:create:${plan.targetThingId}`,
      label: "新增收件匣內容",
      blockedAction: "保存這段原文",
      recommendation: "原文仍保留在輸入框，可稍後安全重試。",
      plan,
    });
    if (!result.ok) return;
    dirty = false;
    closeSheet(() => {
      showToast("已加入收件匣");
      onCreated?.();
    });
  }));
  return sheet;
}

function selectedTarget(sheet) {
  return qs('input[name="inbox-target"]:checked', sheet)?.value ?? "assignment";
}

function resultFromItem(item) {
  return item?.parse_result && Object.keys(item.parse_result).length
    ? item.parse_result
    : null;
}

export function openInboxConversion(item, { onConverted = null } = {}) {
  const context = dataContext();
  const runtime = context.runtime;
  if (!runtime?.repository) return null;
  let currentThing = runtime.repository.get("things", item.thing.id);
  let currentInbox = item.inboxItem?.id
    ? runtime.repository.get("inbox_items", item.inboxItem.id)
    : item.inboxItem;
  if (!currentThing) {
    showToast("這筆內容已不存在，請重新開啟收件匣");
    return null;
  }
  let selectedCourseId = currentThing.course_id ?? resultFromItem(currentInbox)?.courseId ?? null;
  let dirty = false;
  let composing = false;
  let pending = false;
  const selectedCourse = () => runtime.repository.get("courses", selectedCourseId);
  const initialTarget = TARGET_LABELS[resultFromItem(currentInbox)?.targetType]
    ? resultFromItem(currentInbox).targetType
    : "assignment";
  const closeEditor = () => {
    dirty = false;
    closeSheet();
  };
  const requestClose = () => {
    if (pending) {
      showToast("目前操作仍在處理，完成後即可安全關閉");
      return false;
    }
    if (!dirty) return closeEditor();
    openConfirm({
      title: "放棄尚未儲存的收件匣修改？",
      message: "原本已保存的內容不受影響，這次修改會被放棄。",
      confirmLabel: "放棄變更",
      danger: true,
      cancelLabel: "繼續編輯",
      onConfirm: closeEditor,
    });
    return false;
  };
  const sheet = openSheet({
    title: "整理收件匣",
    className: "inbox-conversion-sheet inbox-editor-sheet",
    onRequestClose: requestClose,
    body: html`
      <label class="field">
        <span>原文</span>
        <textarea rows="7" maxlength="${INBOX_SOURCE_LIMIT}" data-conversion-source autocomplete="off">${item.rawContent}</textarea>
        <span class="field-hint" data-conversion-count>${item.rawContent.length}／${INBOX_SOURCE_LIMIT}</span>
      </label>
      <div class="inbox-edit-actions">
        <button class="button secondary" type="button" data-conversion-save-edit>儲存修改</button>
        <button class="button secondary" type="button" data-conversion-parse>解析原文</button>
      </div>
      <section class="inbox-parse-region" aria-labelledby="inbox-parse-heading">
        <h3 id="inbox-parse-heading">解析摘要</h3>
        <div data-conversion-parse-summary>${raw(parseSummaryMarkup(resultFromItem(currentInbox)))}</div>
      </section>
      <div class="field">
        <label for="inbox-conversion-title">名稱</label>
        <input id="inbox-conversion-title" type="text" maxlength="120" value="${currentThing.title}" data-conversion-title />
        <span class="field-error" data-conversion-error hidden></span>
      </div>
      <div class="field">
        <span class="field-label">課程</span>
        <button class="picker-button" type="button" data-conversion-course aria-label="選擇課程">
          <span data-conversion-course-label>${selectedCourse()?.name ?? "未分類課程"}</span>
          <span aria-hidden="true">›</span>
        </button>
      </div>
      <fieldset class="inbox-target-fieldset">
        <legend>整理成</legend>
        <div class="segmented inbox-target-control">
          ${Object.entries(TARGET_LABELS).map(([value, label]) => raw(html`
            <label>
              <input type="radio" name="inbox-target" value="${value}" ${initialTarget === value ? raw("checked") : ""} />
              ${label}
            </label>
          `))}
        </div>
      </fieldset>
      <div class="inbox-date-fields">
        <div class="field">
          <label for="inbox-conversion-date" data-conversion-date-label>截止日期</label>
          <input id="inbox-conversion-date" type="date" value="${resultFromItem(currentInbox)?.date ?? ""}" data-conversion-date />
        </div>
        <div class="field">
          <label for="inbox-conversion-time">時間</label>
          <input id="inbox-conversion-time" type="time" value="${resultFromItem(currentInbox)?.time ?? ""}" data-conversion-time ${resultFromItem(currentInbox)?.date ? "" : raw("disabled")} />
        </div>
      </div>
      <p class="field-hint" data-conversion-hint></p>
      ${imageCapabilityMarkup()}
      <div class="inbox-resolution-actions">
        <button class="button secondary" type="button" data-inbox-handled>標記已處理</button>
        <button class="button danger" type="button" data-inbox-delete>移到垃圾桶</button>
      </div>
    `,
    footer: html`
      <button class="button secondary" type="button" data-conversion-cancel>取消</button>
      <button class="button primary" type="button" data-conversion-convert>轉成${TARGET_LABELS[initialTarget]}</button>
    `,
  });
  const sourceInput = qs("[data-conversion-source]", sheet);
  const titleInput = qs("[data-conversion-title]", sheet);
  const dateInput = qs("[data-conversion-date]", sheet);
  const timeInput = qs("[data-conversion-time]", sheet);
  const dateLabel = qs("[data-conversion-date-label]", sheet);
  const error = qs("[data-conversion-error]", sheet);
  const courseButton = qs("[data-conversion-course]", sheet);
  const courseLabel = qs("[data-conversion-course-label]", sheet);
  const parseSummary = qs("[data-conversion-parse-summary]", sheet);
  const count = qs("[data-conversion-count]", sheet);
  const parseButton = qs("[data-conversion-parse]", sheet);
  const saveEditButton = qs("[data-conversion-save-edit]", sheet);
  const convertButton = qs("[data-conversion-convert]", sheet.parentElement);

  const syncControls = () => {
    const type = selectedTarget(sheet);
    dateLabel.textContent = type === "assignment" ? "截止日期" : "日期";
    convertButton.textContent = `轉成${TARGET_LABELS[type]}`;
    timeInput.disabled = !dateInput.value;
    if (!dateInput.value) timeInput.value = "";
    qs("[data-conversion-hint]", sheet).textContent = type === "assignment"
      ? "截止日期可稍後再補；未設定時不會自動填入今天。"
      : type === "school-event"
        ? "這會建立私人校務待辦，不修改官方行事曆；日期必須由你確認。"
        : `${TARGET_LABELS[type]}需要明確日期，Flowday 不會自行猜測。`;
  };
  const syncDirty = () => {
    dirty = true;
    count.textContent = `${sourceInput.value.length}／${INBOX_SOURCE_LIMIT}`;
    parseButton.disabled = composing || !sourceInput.value.trim();
    error.hidden = true;
  };
  const refreshCurrent = () => {
    currentThing = runtime.repository.get("things", item.thing.id) ?? currentThing;
    currentInbox = runtime.repository.list("inbox_items")
      .find((row) => row.thing_id === currentThing.id) ?? currentInbox;
  };
  const editorEntities = () => ({
    sourceThing: {
      ...currentThing,
      title: titleInput.value.trim() || currentThing.title,
      source_text: sourceInput.value.trim() || currentThing.source_text,
      course_id: selectedCourseId,
    },
    inboxItem: {
      ...currentInbox,
      raw_content: sourceInput.value.trim() || currentInbox?.raw_content || currentThing.source_text,
    },
  });
  const setTarget = (type) => {
    const target = qs(`input[name="inbox-target"][value="${type}"]`, sheet);
    if (target) target.checked = true;
  };
  const syncPreview = (preview, result) => {
    setHTML(parseSummary, parseSummaryMarkup(result));
    if ((!titleInput.value.trim() || titleInput.value.trim() === "待整理內容") && result.title) {
      titleInput.value = result.title;
    }
    if (TARGET_LABELS[preview.targetType]) setTarget(preview.targetType);
    if (result.courseId && runtime.repository.get("courses", result.courseId)) {
      selectedCourseId = result.courseId;
      courseLabel.textContent = selectedCourse()?.name ?? "未分類課程";
    }
    dateInput.value = result.date ?? "";
    timeInput.value = result.date ? result.time ?? "" : "";
    syncControls();
  };

  courseButton.addEventListener("click", () => {
    openCoursePicker({
      selectedId: selectedCourseId ?? "",
      onSelect: (course) => {
        selectedCourseId = course?.id ?? null;
        courseLabel.textContent = course?.name ?? "未分類課程";
        dirty = true;
      },
    });
  });
  sheet.querySelectorAll('input[name="inbox-target"]').forEach((control) => {
    control.addEventListener("change", () => {
      dirty = true;
      syncControls();
    });
  });
  [sourceInput, titleInput, dateInput, timeInput].forEach((control) => {
    control.addEventListener("input", syncDirty);
    control.addEventListener("change", syncDirty);
  });
  sourceInput.addEventListener("compositionstart", () => {
    composing = true;
    parseButton.disabled = true;
  });
  sourceInput.addEventListener("compositionend", () => {
    composing = false;
    syncDirty();
  });
  syncControls();

  saveEditButton.addEventListener("click", () => withPendingButton(saveEditButton, "儲存中…", async () => {
    let plan;
    try {
      plan = buildInboxUpdatePlan({
        sourceThing: currentThing,
        inboxItem: currentInbox,
        rawContent: sourceInput.value,
        title: titleInput.value,
      });
    } catch {
      error.textContent = "原文不可空白；若不再需要，請改用移到垃圾桶。";
      error.hidden = false;
      sourceInput.focus({ preventScroll: true });
      return;
    }
    pending = true;
    const result = await executeInboxPlan({
      key: `inbox:update:${currentThing.id}`,
      label: "儲存收件匣修改",
      blockedAction: "儲存修改",
      recommendation: "修改仍保留在畫面，可稍後安全重試。",
      plan,
    });
    pending = false;
    if (!result.ok) return;
    refreshCurrent();
    dirty = false;
    showToast("收件匣內容已更新");
  }));

  parseButton.addEventListener("click", () => withPendingButton(parseButton, "解析中…", async () => {
    if (!sourceInput.value.trim()) {
      error.textContent = "請先輸入要解析的原文。";
      error.hidden = false;
      return;
    }
    let preview = null;
    let plan = null;
    let titleForPlan = titleInput.value;
    pending = true;
    const result = await runOperation({
      key: `inbox:parse:${currentThing.id}`,
      label: "解析收件匣原文",
      location: "收件匣 → 解析原文",
      blockedAction: "解析並保存結果",
      reason: "目前無法完成本機解析或保存解析結果",
      recommendation: "原文仍保留在畫面；可稍後重新解析或手動整理。",
      routeSensitive: false,
      execute: async () => {
        preview = createQuickAddPreview(sourceInput.value, {
          accountId: runtime.accountId,
          courses: context.courses,
          assignments: context.assignments,
          reference: new Date(),
        });
        const parsedTitle = preview.editable.title;
        titleForPlan = (!titleInput.value.trim() || titleInput.value.trim() === "待整理內容")
          ? parsedTitle || titleInput.value
          : titleInput.value;
        plan = buildInboxParsePlan({
          sourceThing: currentThing,
          inboxItem: currentInbox,
          rawContent: sourceInput.value,
          title: titleForPlan,
          preview,
        });
        return executeTransactionPlan(runtime.repository, plan);
      },
    });
    pending = false;
    if (!result.ok) return;
    refreshCurrent();
    titleInput.value = titleForPlan;
    syncPreview(preview, plan.parseResult);
    dirty = false;
    showToast("解析完成，請確認後再轉換");
  }));

  convertButton.addEventListener("click", () => withPendingButton(convertButton, "儲存中…", async () => {
    const title = titleInput.value.trim();
    if (!title) {
      error.textContent = "請輸入名稱。";
      error.hidden = false;
      titleInput.focus({ preventScroll: true });
      return;
    }
    if (!sourceInput.value.trim()) {
      error.textContent = "原文不可空白。";
      error.hidden = false;
      sourceInput.focus({ preventScroll: true });
      return;
    }
    const type = selectedTarget(sheet);
    const date = dateInput.value || null;
    const time = date ? timeInput.value || null : null;
    if (["exam", "reminder", "school-event"].includes(type) && !date) {
      error.textContent = `請先設定${TARGET_LABELS[type]}日期。`;
      error.hidden = false;
      dateInput.focus({ preventScroll: true });
      return;
    }
    const overrides = { title, course_id: selectedCourseId };
    if (type === "assignment") {
      overrides.due_date = date;
      overrides.due_time = time;
    } else {
      overrides.start_date = date;
      overrides.start_time = time;
    }
    const sourceThing = {
      ...currentThing,
      title,
      source_text: sourceInput.value,
      course_id: selectedCourseId,
    };
    const inboxItem = {
      ...currentInbox,
      raw_content: sourceInput.value,
    };
    let duplicateTargetId = null;
    pending = true;
    const result = await runOperation({
      key: `inbox:convert:${currentThing.id}`,
      label: `轉成${TARGET_LABELS[type]}`,
      location: "收件匣 → 整理內容",
      blockedAction: `將內容轉成${TARGET_LABELS[type]}`,
      reason: "目前無法建立正式事項或更新收件匣狀態",
      recommendation: "原始內容與修改仍在畫面；請稍後再試一次。",
      routeSensitive: false,
      execute: () => {
        const conversionPlan = buildInboxConversionPlan({
          sourceThing,
          inboxItem,
          targetType: type,
          overrides,
          existingThings: runtime.repository.list("things"),
          accountId: runtime.accountId,
        });
        duplicateTargetId = conversionPlan.status === "duplicate"
          ? conversionPlan.duplicateThingId
          : null;
        const plan = duplicateTargetId
          ? buildInboxHandledPlan(editorEntities())
          : conversionPlan;
        return executeTransactionPlan(runtime.repository, plan);
      },
    });
    pending = false;
    if (!result.ok) return;
    dirty = false;
    const targetId = duplicateTargetId ?? result.value.targetThingId;
    closeSheet(() => {
      showToast(duplicateTargetId ? "已有相同內容，收件匣已標記處理" : `已轉成${TARGET_LABELS[type]}`);
      if (targetId) navigate(routeForTarget(type, targetId));
      else onConverted?.();
    });
  }));

  qs("[data-conversion-cancel]", sheet.parentElement).addEventListener("click", requestClose);
  qs("[data-inbox-handled]", sheet).addEventListener("click", async (event) => {
    const button = event.currentTarget;
    await withPendingButton(button, "處理中…", async () => {
      const plan = buildInboxHandledPlan(editorEntities());
      pending = true;
      const result = await executeInboxPlan({
        key: `inbox:handled:${currentThing.id}`,
        label: "標記收件匣已處理",
        blockedAction: "標記已處理",
        recommendation: "內容仍保留在收件匣，可稍後再試。",
        plan,
      });
      pending = false;
      if (!result.ok) return;
      dirty = false;
      closeSheet(() => {
        showToast("已標記為處理完成");
        onConverted?.();
      });
    });
  });
  qs("[data-inbox-delete]", sheet).addEventListener("click", () => {
    openConfirm({
      title: `將「${currentThing.title}」移到垃圾桶？`,
      message: "原文與解析紀錄會一起移到垃圾桶，之後仍可復原。",
      confirmLabel: "移到垃圾桶",
      danger: true,
      onConfirm: async () => {
        const plan = buildInboxDeletePlan({ sourceThing: currentThing, inboxItem: currentInbox });
        pending = true;
        const result = await executeInboxPlan({
          key: `inbox:delete:${currentThing.id}`,
          label: "刪除收件匣內容",
          blockedAction: "將內容移到垃圾桶",
          recommendation: "內容仍保留在收件匣，可稍後再試。",
          plan,
        });
        pending = false;
        if (!result.ok) return;
        dirty = false;
        closeSheet(() => {
          showToast("已移到垃圾桶");
          onConverted?.();
        });
      },
    });
  });
  return sheet;
}

async function mergeSelected(model, selectedIds, paint) {
  if (selectedIds.length !== 2) return;
  const [primary, secondary] = selectedIds
    .map((id) => model.items.find((item) => item.thing.id === id))
    .filter(Boolean);
  if (!primary || !secondary) return;
  openConfirm({
    title: "合併這兩筆收件匣內容？",
    message: `將保留「${primary.thing.title}」作為主要項目，兩段不重複的原文會合併；另一筆會移到垃圾桶。`,
    confirmLabel: "確認合併",
    onConfirm: async () => {
      const plan = buildInboxMergePlan({
        primaryThing: primary.thing,
        primaryInboxItem: primary.inboxItem,
        secondaryThing: secondary.thing,
        secondaryInboxItem: secondary.inboxItem,
      });
      const result = await executeInboxPlan({
        key: `inbox:merge:${primary.thing.id}:${secondary.thing.id}`,
        label: "合併收件匣內容",
        blockedAction: "合併兩筆內容",
        recommendation: "兩筆原文都仍保留，可稍後安全重試。",
        plan,
      });
      if (!result.ok) return;
      showToast("兩筆內容已合併");
      paint();
    },
  });
}

export function renderInbox(root) {
  const paint = () => {
    const model = inboxViewModel(flowdayRuntime()?.repository?.snapshot?.() ?? {});
    setHTML(root, inboxViewMarkup(model));
    root.querySelectorAll("[data-inbox-add]").forEach((button) => {
      button.addEventListener("click", () => openInboxCreate({ onCreated: paint }));
    });
    root.querySelectorAll("[data-inbox-thing]").forEach((button) => {
      button.addEventListener("click", () => {
        const item = model.items.find((candidate) => candidate.thing.id === button.dataset.inboxThing);
        if (item) openInboxConversion(item, { onConverted: paint });
      });
    });
    const selected = new Set();
    const mergeButton = qs("[data-inbox-merge]", root);
    const selectionCount = qs("[data-inbox-selection-count]", root);
    root.querySelectorAll("[data-inbox-select]").forEach((checkbox) => {
      checkbox.addEventListener("change", () => {
        if (checkbox.checked && selected.size >= 2) {
          checkbox.checked = false;
          showToast("一次請選取兩筆內容");
          return;
        }
        if (checkbox.checked) selected.add(checkbox.value);
        else selected.delete(checkbox.value);
        if (selectionCount) selectionCount.textContent = selected.size
          ? `已選取 ${selected.size} 筆${selected.size === 2 ? "，可合併" : ""}`
          : "選取兩筆即可合併";
        if (mergeButton) mergeButton.disabled = selected.size !== 2;
      });
    });
    mergeButton?.addEventListener("click", () => mergeSelected(model, [...selected], paint));
  };
  paint();
}
