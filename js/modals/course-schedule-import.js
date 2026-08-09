import { showToast } from "../components/feedback.js";
import { icon } from "../components/icons.js";
import { previewCourseScheduleImport } from "../courses/import-plans.js";
import { detectCourseImportCapability } from "../courses/import-parsers.js";
import { executeTransactionPlan } from "../data/transaction-plans.js";
import { runOperation } from "../diagnostics/operations.js";
import { html, qs, raw, setHTML } from "../utils/dom.js";
import { closeSheet, openConfirm, openSheet } from "./sheet.js";

const MAX_IMPORT_BYTES = 500_000;
const PREVIEW_ROW_LIMIT = 120;
const PASTE_FILE_NAMES = Object.freeze({
  csv: "pasted-course-schedule.csv",
  tsv: "pasted-course-schedule.tsv",
  ics: "pasted-course-schedule.ics",
});
const FORMAT_LABELS = Object.freeze({ csv: "CSV", tsv: "TSV", ics: "iCalendar" });
const ROW_STATUS = Object.freeze({
  ready: ["可新增", "is-ready"],
  update: ["將更新", "is-update"],
  duplicate: ["已存在", "is-duplicate"],
  error: ["需要修正", "is-error"],
});

function text(value) {
  return String(value ?? "").trim();
}

function entityLabel(entityType) {
  return entityType === "course_occurrence_exceptions" ? "臨時異動" : "上課規則";
}

function selectOptionMarkup(rows, selectedId) {
  return rows.map((row) => raw(html`
    <option value="${row.id}" ${row.id === selectedId ? "selected" : ""}>${row.name || `${row.start_date ?? ""}－${row.end_date ?? ""}`}</option>
  `));
}

export function courseImportInputMarkup({
  course,
  semesters = [],
  format = "csv",
  source = "",
  selectedSemesterId = "",
  fileName = "",
  message = "",
} = {}) {
  return html`
    <div class="course-import-flow" data-course-import-input>
      <div class="course-import-context" aria-label="匯入關聯">
        <span><small>ICS 預設課程</small><strong>${course?.name ?? "未設定課程"}</strong></span>
        <label>
          <span>ICS 預設學期</span>
          <select data-course-import-semester aria-label="ICS 預設學期">
            <option value="">不指定學期</option>
            ${selectOptionMarkup(semesters, selectedSemesterId)}
          </select>
        </label>
      </div>

      <fieldset class="course-import-format">
        <legend>貼上內容的格式</legend>
        <div class="segmented compact-segmented">
          ${Object.entries(FORMAT_LABELS).map(([value, label]) => raw(html`
            <label>
              <input type="radio" name="course-import-format" value="${value}" ${format === value ? "checked" : ""}>
              ${label}
            </label>
          `))}
        </div>
      </fieldset>

      <label class="course-import-file-picker">
        <input
          type="file"
          accept=".csv,.tsv,.ics,.xls,.xlsx,.xlsm,.xlsb,text/csv,text/tab-separated-values,text/calendar,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          data-course-import-file
        >
        <span>${raw(icon("upload"))}<strong>選擇課表檔案</strong><small>CSV／TSV／ICS，最多 500 KB</small></span>
      </label>
      ${fileName ? raw(html`<p class="course-import-file-name">已選擇：${fileName}</p>`) : ""}

      <div class="course-import-separator" aria-hidden="true"><span>或貼上文字</span></div>
      <label class="field course-import-source-field">
        <span class="field-label">課表內容</span>
        <textarea
          data-course-import-source
          rows="8"
          maxlength="500000"
          spellcheck="false"
          autocapitalize="off"
          placeholder="CSV 範例：課程,學期,星期,開始時間,結束時間…"
        >${source}</textarea>
        <span class="field-hint">CSV／TSV 請包含課程名稱或 ID；ICS 未指定課程與學期時，會使用目前課程與上方學期。</span>
      </label>
      <details class="course-import-help">
        <summary>檔案格式與 Excel 說明</summary>
        <p>CSV 必要欄位：課程、星期、開始時間、結束時間。Excel 檔無法在不加入解析套件時安全讀取，請先在 Excel 另存為「CSV UTF-8」。</p>
        <p>ICS 只接受明確的本地時間與每週規則；UTC、不明時區、每日或每月重複不會被猜測轉換。</p>
      </details>
      <p class="form-error" data-course-import-message role="alert" ${message ? "" : "hidden"}>${message}</p>
    </div>
  `;
}

function recordSummary(record, courseNames, semesterNames) {
  const entity = record.entity;
  if (record.entityType === "course_occurrence_exceptions") {
    return `臨時異動・${entity.occurrence_date}`;
  }
  const course = courseNames.get(entity.course_id) ?? "未知課程";
  const semester = entity.semester_id ? semesterNames.get(entity.semester_id) ?? "未知學期" : "未指定學期";
  return `${course}・${semester}・星期${["日", "一", "二", "三", "四", "五", "六"][entity.weekday] ?? "？"} ${entity.start_time}－${entity.end_time}`;
}

export function courseImportPreviewMarkup(preview, {
  courseNames = new Map(),
  semesterNames = new Map(),
  fileName = "",
} = {}) {
  const counts = preview?.counts ?? {};
  const rows = preview?.rows ?? [];
  const visibleRows = rows.slice(0, PREVIEW_ROW_LIMIT);
  const rowRanges = rows.map((row) => [
    Number(row.rowNumber),
    Number(row.endLine ?? row.rowNumber),
  ]);
  const globalIssues = (preview?.issues ?? []).filter((item) => {
    const line = Number(item.rowNumber);
    return !Number.isFinite(line) || !rowRanges.some(([start, end]) => line >= start && line <= end);
  });
  return html`
    <div class="course-import-flow course-import-preview" data-course-import-preview aria-live="polite">
      <div class="course-import-preview-heading">
        <span class="agenda-inline-empty-icon" aria-hidden="true">${raw(icon(preview?.transactionPlan ? "check" : "info"))}</span>
        <span>
          <strong>${preview?.transactionPlan ? "匯入預覽已完成" : "目前沒有可匯入的資料"}</strong>
          <small>${fileName || FORMAT_LABELS[preview?.format] || "貼上內容"}</small>
        </span>
      </div>

      <dl class="course-import-counts" aria-label="課表匯入摘要">
        <div><dt>新增</dt><dd>${counts.ready ?? 0}</dd></div>
        <div><dt>更新</dt><dd>${counts.updates ?? 0}</dd></div>
        <div><dt>已存在</dt><dd>${counts.duplicates ?? 0}</dd></div>
        <div><dt>錯誤</dt><dd>${counts.errors ?? 0}</dd></div>
      </dl>

      ${preview?.status === "partial" ? raw(html`
        <div class="course-import-warning" role="status">
          <strong>部分列需要修正</strong>
          <p>只有下方標示「可新增」或「將更新」的資料會在你確認後寫入；錯誤列會略過。</p>
        </div>
      `) : ""}

      ${globalIssues.length ? raw(html`
        <div class="course-import-global-issues">
          ${globalIssues.map((item) => raw(html`<p>${item.message}</p>`))}
        </div>
      `) : ""}

      ${rows.length ? raw(html`
        <ol class="course-import-row-list">
          ${visibleRows.map((row) => {
            const [label, className] = ROW_STATUS[row.status] ?? ROW_STATUS.error;
            return raw(html`
              <li class="${className}">
                <div class="course-import-row-heading">
                  <strong>第 ${row.rowNumber} 行</strong>
                  <span>${label}</span>
                </div>
                ${row.entities?.length ? raw(html`
                  <ul class="course-import-entity-list">
                    ${row.entities.map((record) => raw(html`
                      <li><span>${entityLabel(record.entityType)}</span><strong>${recordSummary(record, courseNames, semesterNames)}</strong></li>
                    `))}
                  </ul>
                `) : ""}
                ${row.issues?.map((item) => raw(html`<p class="course-import-row-error">${item.message}</p>`))}
                <details>
                  <summary>查看來源文字</summary>
                  <pre>${row.sourceText}</pre>
                </details>
              </li>
            `);
          })}
        </ol>
        ${rows.length > visibleRows.length ? raw(html`
          <p class="prototype-note">為保持 iPhone 操作流暢，畫面先顯示前 ${visibleRows.length} 列；匯入摘要已計入全部 ${rows.length} 列。</p>
        `) : ""}
      `) : raw(html`
        <div class="agenda-inline-empty">
          <span class="agenda-inline-empty-icon" aria-hidden="true">${raw(icon("calendar"))}</span>
          <span><strong>沒有可預覽的課表列</strong><small>返回修改檔案格式或貼上內容後再試一次。</small></span>
        </div>
      `)}
      <p class="prototype-note">正式資料尚未變更。只有按下確認匯入後，Flowday 才會以單一交易寫入上方有效資料。</p>
    </div>
  `;
}

function inputFooterMarkup({ canPreview }) {
  return html`
    <button class="button secondary" type="button" data-course-import-cancel>取消</button>
    <button class="button primary" type="button" data-course-import-preview-action ${canPreview ? "" : "disabled"}>預覽匯入</button>
  `;
}

function previewFooterMarkup(preview) {
  const total = (preview?.counts?.ready ?? 0) + (preview?.counts?.updates ?? 0);
  return html`
    <button class="button secondary" type="button" data-course-import-edit>返回修改</button>
    <button class="button primary" type="button" data-course-import-confirm ${preview?.transactionPlan ? "" : "disabled"}>
      ${total ? `確認匯入 ${total} 筆` : "無可匯入資料"}
    </button>
  `;
}

function updateSheetRegion(sheet, selector, markup) {
  const node = qs(selector, sheet.parentElement);
  if (node) setHTML(node, markup);
}

export function openCourseScheduleImport({
  repository,
  course,
  defaultSemesterId = "",
  onImported = null,
} = {}) {
  if (!repository?.accountId || !course) return null;
  const semesters = repository.list("semesters");
  const state = {
    format: "csv",
    source: "",
    fileName: "",
    mimeType: "",
    selectedSemesterId: defaultSemesterId || semesters.find((row) => row.is_active)?.id || "",
    preview: null,
    dirty: false,
    pending: false,
    message: "",
  };

  const shouldConfirmClose = () => state.dirty && !state.pending;
  const closeImport = () => {
    state.dirty = false;
    closeSheet();
  };
  const requestClose = () => {
    if (state.pending) {
      showToast("課表仍在處理，完成後即可安全關閉");
      return false;
    }
    if (!shouldConfirmClose()) return closeImport();
    openConfirm({
      title: "放棄課表匯入內容？",
      message: "尚未匯入的檔案、貼上文字與預覽結果會從畫面移除，正式課表不受影響。",
      confirmLabel: "放棄並離開",
      danger: true,
      onConfirm: closeImport,
    });
    return false;
  };

  const sheet = openSheet({
    title: "匯入課表",
    className: "course-schedule-import-sheet",
    onRequestClose: requestClose,
    body: courseImportInputMarkup({
      course,
      semesters,
      format: state.format,
      selectedSemesterId: state.selectedSemesterId,
    }),
    footer: inputFooterMarkup({ canPreview: false }),
  });

  const previewOptions = () => ({
    accountId: repository.accountId,
    courses: repository.list("courses"),
    semesters: repository.list("semesters"),
    existingRules: repository.list("course_schedule_rules"),
    existingExceptions: repository.list("course_occurrence_exceptions"),
    courseId: course.id,
    semesterId: state.selectedSemesterId || undefined,
    fileName: state.fileName || PASTE_FILE_NAMES[state.format],
    mimeType: state.mimeType,
    source: state.source,
  });

  const renderInput = () => {
    updateSheetRegion(sheet, ".sheet-body", courseImportInputMarkup({
      course,
      semesters,
      format: state.format,
      source: state.source,
      selectedSemesterId: state.selectedSemesterId,
      fileName: state.fileName,
      message: state.message,
    }));
    updateSheetRegion(sheet, ".sheet-footer", inputFooterMarkup({ canPreview: Boolean(text(state.source)) }));
    bindInput();
  };

  const renderPreview = () => {
    const courseNames = new Map(repository.list("courses").map((row) => [row.id, row.name]));
    const semesterNames = new Map(repository.list("semesters").map((row) => [row.id, row.name]));
    updateSheetRegion(sheet, ".sheet-body", courseImportPreviewMarkup(state.preview, {
      courseNames,
      semesterNames,
      fileName: state.fileName || FORMAT_LABELS[state.format],
    }));
    updateSheetRegion(sheet, ".sheet-footer", previewFooterMarkup(state.preview));
    bindPreview();
    qs(".sheet-body", sheet.parentElement)?.scrollTo({ top: 0, behavior: "auto" });
  };

  const calculatePreview = (key, label) => runOperation({
    key,
    label,
    location: `課程 → ${course.name} → 課表設定 → 匯入`,
    blockedAction: "整理課表匯入預覽",
    recommendation: "原始檔案與貼上內容仍保留，請確認格式後再試一次。",
    timeoutMs: 8000,
    execute: () => previewCourseScheduleImport(previewOptions()),
  });

  const buildPreview = async () => {
    if (state.pending) return;
    state.message = "";
    if (!text(state.source)) {
      state.message = "請先選擇檔案或貼上課表內容。";
      renderInput();
      return;
    }
    state.pending = true;
    const previewButton = qs("[data-course-import-preview-action]", sheet.parentElement);
    if (previewButton) {
      previewButton.disabled = true;
      previewButton.setAttribute("aria-busy", "true");
      previewButton.textContent = "整理中";
    }
    const result = await calculatePreview(
      `course-schedule-import-preview:${course.id}`,
      "整理課表匯入預覽",
    );
    state.pending = false;
    if (!result.ok) {
      state.message = "課表內容未能完成整理。原始內容仍保留，請確認格式後重試。";
      renderInput();
      return;
    }
    state.preview = result.value;
    state.dirty = true;
    renderPreview();
  };

  const planSignature = (preview) => JSON.stringify(preview?.transactionPlan?.operations ?? []);

  const refreshStalePreview = async () => {
    const result = await calculatePreview(
      `course-schedule-import-refresh:${course.id}`,
      "確認課表預覽仍為最新",
    );
    if (!result.ok) return { ok: false, current: false };
    if (planSignature(result.value) === planSignature(state.preview)) {
      return { ok: true, current: true };
    }
    state.preview = result.value;
    return { ok: true, current: false };
  };

  const executeImport = async () => {
    if (state.pending || !state.preview?.transactionPlan) return;
    state.pending = true;
    const confirmButton = qs("[data-course-import-confirm]", sheet.parentElement);
    if (confirmButton) {
      confirmButton.disabled = true;
      confirmButton.textContent = "匯入中";
    }
    const freshness = await refreshStalePreview();
    if (!freshness.ok) {
      state.pending = false;
      if (confirmButton) {
        confirmButton.disabled = false;
        confirmButton.textContent = "重新確認後匯入";
      }
      return;
    }
    if (!freshness.current) {
      state.pending = false;
      renderPreview();
      showToast("課表資料剛剛有更新，已重新整理預覽，請再確認一次");
      return;
    }
    const result = await runOperation({
      key: `course-schedule-import:${course.id}`,
      label: "匯入課表",
      location: `課程 → ${course.name} → 課表設定 → 匯入`,
      blockedAction: "匯入課表資料",
      recommendation: "原始檔案與預覽仍保留在畫面上，請確認內容後安全重試。",
      timeoutMs: 15_000,
      routeSensitive: true,
      retry: executeImport,
      execute: () => executeTransactionPlan(repository, state.preview.transactionPlan),
    });
    state.pending = false;
    if (result.ok && result.value?.ok) {
      const imported = result.value.entities.length;
      state.dirty = false;
      closeSheet(() => {
        showToast(`已匯入 ${imported} 筆課表資料`);
        onImported?.(result.value);
      });
      return;
    }
    if (confirmButton) {
      confirmButton.disabled = false;
      confirmButton.textContent = `重試匯入 ${(state.preview.counts.ready ?? 0) + (state.preview.counts.updates ?? 0)} 筆`;
    }
  };

  function bindInput() {
    const body = qs(".sheet-body", sheet.parentElement);
    const source = qs("[data-course-import-source]", body);
    const file = qs("[data-course-import-file]", body);
    const semester = qs("[data-course-import-semester]", body);
    const previewButton = qs("[data-course-import-preview-action]", sheet.parentElement);
    const cancelButton = qs("[data-course-import-cancel]", sheet.parentElement);
    source?.addEventListener("input", () => {
      state.source = source.value;
      state.fileName = "";
      state.mimeType = "";
      state.preview = null;
      state.message = "";
      state.dirty = Boolean(text(state.source));
      const message = qs("[data-course-import-message]", body);
      if (message) {
        message.textContent = "";
        message.hidden = true;
      }
      if (previewButton) previewButton.disabled = !text(state.source);
    });
    body?.querySelectorAll('input[name="course-import-format"]').forEach((control) => {
      control.addEventListener("change", () => {
        state.format = control.value;
        state.fileName = "";
        state.mimeType = "";
        state.preview = null;
        state.dirty ||= Boolean(text(state.source));
      });
    });
    semester?.addEventListener("change", () => {
      state.selectedSemesterId = semester.value;
      state.preview = null;
      state.dirty ||= Boolean(text(state.source));
    });
    file?.addEventListener("change", async () => {
      const selected = file.files?.[0];
      if (!selected) return;
      const capability = detectCourseImportCapability({ fileName: selected.name, mimeType: selected.type });
      if (!capability.supported) {
        state.message = capability.reason;
        renderInput();
        return;
      }
      if (selected.size > MAX_IMPORT_BYTES) {
        state.message = "檔案超過 500 KB，Flowday 沒有讀取或寫入內容。請先縮小檔案後再試一次。";
        renderInput();
        return;
      }
      state.pending = true;
      const read = await runOperation({
        key: `course-schedule-import-read:${course.id}`,
        label: "讀取課表檔案",
        location: `課程 → ${course.name} → 課表設定 → 匯入`,
        blockedAction: "讀取所選課表檔案",
        recommendation: "原本輸入仍保留；請重新選擇檔案，或改用貼上文字。",
        timeoutMs: 8000,
        execute: () => selected.text(),
      });
      state.pending = false;
      if (!read.ok) {
        state.message = "無法讀取這個檔案。原本內容仍保留，請重新選擇或改用貼上。";
        renderInput();
        return;
      }
      state.fileName = selected.name;
      state.mimeType = selected.type;
      state.preview = null;
      state.dirty = true;
      state.format = capability.format;
      state.source = read.value;
      state.message = "";
      renderInput();
      qs("[data-course-import-source]", sheet)?.focus({ preventScroll: true });
    });
    previewButton?.addEventListener("click", buildPreview);
    cancelButton?.addEventListener("click", requestClose);
  }

  function bindPreview() {
    qs("[data-course-import-edit]", sheet.parentElement)?.addEventListener("click", renderInput);
    qs("[data-course-import-confirm]", sheet.parentElement)?.addEventListener("click", () => {
      if (!state.preview?.transactionPlan || state.pending) return;
      const total = (state.preview.counts.ready ?? 0) + (state.preview.counts.updates ?? 0);
      openConfirm({
        title: `確認匯入 ${total} 筆課表資料？`,
        message: state.preview.counts.errors
          ? `${state.preview.counts.errors} 列錯誤內容會略過；有效資料會以單一交易寫入，失敗時不會只寫入一半。`
          : "Flowday 會以單一交易新增或更新預覽中的課表資料；重複資料不會再次建立。",
        confirmLabel: "確認匯入",
        onConfirm: executeImport,
      });
    });
  }

  bindInput();
  return sheet;
}
