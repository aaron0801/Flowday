import { showToast } from "../components/feedback.js";
import { bindDateSettingRows, courseStyle, missingEntityPage } from "../components/ui.js";
import {
  guardEntity,
  runOperation,
  withPendingButton,
} from "../diagnostics/operations.js";
import {
  FORM_LIMITS,
  reportFormValidation,
  validateAssignmentValues,
} from "../diagnostics/validation.js";
import { deleteAssignment, updateAssignment } from "../data/durable-actions.js";
import {
  attachmentProviders,
  normalizeAssignmentAttachments,
} from "../assignments/attachment-domain.js";
import {
  DeliveryValidationError,
  normalizeAssignmentDelivery,
  normalizedExternalUrl,
  pendingDeliverables,
} from "../assignments/delivery-domain.js";
import { openCoursePicker } from "../modals/course-picker.js";
import { openConfirm } from "../modals/sheet.js";
import { back, navigate, previousRoute, setNavigationGuard } from "../router.js";
import { getAssignment, getCourse, getState } from "../state.js";
import { html, qs, qsa, raw, setHTML, uid } from "../utils/dom.js";

function splitDueAt(value) {
  const [date = "", time = ""] = String(value ?? "").split("T");
  return { date, time };
}

function radioGroup(name, values, current) {
  return raw(html`
    <div class="segmented" role="radiogroup" aria-label="${name === "priority" ? "優先度" : "狀態"}">
      ${values.map((value) => raw(html`
        <label>
          <input type="radio" name="${name}" value="${value}" ${value === current ? raw("checked") : ""} />
          ${value}
        </label>
      `))}
    </div>
  `);
}

function editorRow(item, kind) {
  return raw(html`
    <div class="list-editor-row" data-list-row data-item-id="${item.id ?? ""}">
      <input
        type="text"
        value="${item.title ?? item}"
        aria-label="${kind}內容"
        maxlength="240"
        data-list-input
      />
      <button class="list-delete-button" type="button" data-list-delete aria-label="刪除${kind}">刪除</button>
    </div>
  `);
}

function listEditor({ name, title, items, addLabel }) {
  const deliveryPresets = [
    "PDF",
    "JPG",
    "原始檔",
    "報告",
    "實體作品",
    "Moodle 上傳",
    "課堂攜帶",
  ];
  return raw(html`
    <div class="list-editor" data-list-editor="${name}">
      <div class="list-editor-items" data-list-items>
        ${items.map((item) => editorRow(item, title))}
      </div>
      <button class="button ghost list-add-button" type="button" data-list-add>＋ ${addLabel}</button>
      ${name === "deliverables"
        ? raw(html`
            <div class="delivery-preset-list" aria-label="常用交付項目">
              ${deliveryPresets.map((preset) => raw(html`
                <button class="filter-chip" type="button" data-delivery-preset="${preset}">＋ ${preset}</button>
              `))}
            </div>
          `)
        : ""}
    </div>
  `);
}

function attachmentEditorRow(item = {}) {
  const provider = item.provider || "file-info";
  return raw(html`
    <div class="attachment-editor-row card" data-attachment-row data-attachment-id="${item.id ?? ""}">
      <label class="field">
        <span class="field-label">名稱</span>
        <input type="text" maxlength="240" value="${item.name ?? item.title ?? ""}" data-attachment-name placeholder="例如：Figma 原始檔" />
      </label>
      <label class="field">
        <span class="field-label">類型</span>
        <select data-attachment-provider>
          ${attachmentProviders.map((option) => raw(html`
            <option value="${option.value}" ${option.value === provider ? raw("selected") : ""}>${option.label}</option>
          `))}
        </select>
      </label>
      <label class="field">
        <span class="field-label">外部網址（選填）</span>
        <input type="url" inputmode="url" maxlength="2048" value="${item.externalUrl ?? item.url ?? ""}" data-attachment-url placeholder="https://" />
      </label>
      <button class="button ghost danger-text" type="button" data-attachment-delete>移除附件資訊</button>
    </div>
  `);
}

function attachmentEditor(items = []) {
  return raw(html`
    <div class="attachment-editor" data-attachment-editor>
      <div class="attachment-editor-items" data-attachment-items>
        ${items.map(attachmentEditorRow)}
      </div>
      <button class="button ghost" type="button" data-attachment-add>＋ 新增附件或外部連結</button>
      <span class="field-error" data-error="attachments"></span>
      <small class="field-hint">Flowday 只保存檔案資訊與外部連結，不會假裝已將檔案上傳到雲端。</small>
    </div>
  `);
}

function collectAttachments(root) {
  return normalizeAssignmentAttachments(qsa("[data-attachment-row]", root).map((row) => ({
    id: row.dataset.attachmentId || undefined,
    title: qs("[data-attachment-name]", row).value,
    provider: qs("[data-attachment-provider]", row).value,
    externalUrl: qs("[data-attachment-url]", row).value,
  })));
}

function collectItems(root, name, originalItems = []) {
  const original = new Map(originalItems.map((item) => [item.id, item]));
  return qsa(`[data-list-editor="${name}"] [data-list-row]`, root)
    .map((row) => {
      const title = qs("[data-list-input]", row).value.trim();
      const previous = original.get(row.dataset.itemId);
      return title
        ? {
            ...previous,
            id: row.dataset.itemId || undefined,
            title,
          }
        : null;
    })
    .filter(Boolean);
}

function addEditorRow(editor, label) {
  const items = qs("[data-list-items]", editor);
  const holder = document.createElement("div");
  setHTML(holder, html`${editorRow({ id: uid("draft"), title: "" }, label)}`);
  const row = holder.firstElementChild;
  items.append(row);
  qs("[data-list-input]", row).focus();
}

function setBeforeUnload(enabled) {
  if (enabled) window.addEventListener("beforeunload", beforeUnload);
  else window.removeEventListener("beforeunload", beforeUnload);
}

function beforeUnload(event) {
  event.preventDefault();
  event.returnValue = true;
}

function assignmentDeliveryFields(assignment) {
  const group = assignment.groupDetails && typeof assignment.groupDetails === "object"
    ? assignment.groupDetails
    : {};
  const shared = group.sharedLinks?.[0] ?? {};
  return raw(html`
    <details class="editor-section assignment-delivery-editor" open>
      <summary>
        <span>交付管理</span>
        <span class="editor-section-count">規格與繳交</span>
        <span class="editor-section-chevron" aria-hidden="true">›</span>
      </summary>
      <div class="editor-section-body form-grid">
        <div class="field" data-field="assignmentType">
          <label for="edit-assignment-type">作業類型</label>
          <input
            id="edit-assignment-type"
            name="assignmentType"
            value="${assignment.assignmentType ?? ""}"
            maxlength="80"
            list="assignment-type-suggestions"
            placeholder="例如：簡報、報告、作品"
          />
          <datalist id="assignment-type-suggestions">
            <option value="一般作業"></option>
            <option value="簡報"></option>
            <option value="報告"></option>
            <option value="作品"></option>
            <option value="專案"></option>
          </datalist>
        </div>
        <div class="field" data-field="suggestedStartDate">
          <label for="edit-assignment-start-date">建議開始日</label>
          <input id="edit-assignment-start-date" name="suggestedStartDate" type="date" value="${assignment.suggestedStartDate ?? ""}" />
          <span class="field-error" data-error="suggestedStartDate"></span>
        </div>
        <div class="field" data-field="actualStartDate">
          <label for="edit-assignment-actual-start-date">實際開始日</label>
          <input id="edit-assignment-actual-start-date" name="actualStartDate" type="date" value="${assignment.actualStartDate ?? ""}" />
          <span class="field-error" data-error="actualStartDate"></span>
        </div>
        <div class="field" data-field="estimatedMinutes">
          <label for="edit-assignment-estimated">預估時間（分鐘）</label>
          <input id="edit-assignment-estimated" name="estimatedMinutes" type="number" min="0" max="525600" inputmode="numeric" value="${assignment.estimatedMinutes ?? ""}" />
          <span class="field-error" data-error="estimatedMinutes"></span>
        </div>
        <div class="field" data-field="submissionPlatform">
          <label for="edit-assignment-platform">上傳平台或繳交方式</label>
          <input id="edit-assignment-platform" name="submissionPlatform" value="${assignment.submissionPlatform ?? ""}" maxlength="120" placeholder="例如：Moodle、課堂攜帶" />
        </div>
        <div class="field" data-field="submissionUrl">
          <label for="edit-assignment-submission-url">上傳平台網址</label>
          <input id="edit-assignment-submission-url" name="submissionUrl" type="url" inputmode="url" value="${assignment.submissionUrl ?? ""}" placeholder="https://" />
          <span class="field-error" data-error="submissionUrl"></span>
        </div>
        <div class="field" data-field="deliverySpecification">
          <label for="edit-assignment-specification">交付規格</label>
          <textarea id="edit-assignment-specification" name="deliverySpecification" class="textarea-large" maxlength="5000" placeholder="例如：A3 展板、PDF 小於 20MB、實體作品">${assignment.deliverySpecification ?? ""}</textarea>
        </div>
        <div class="field" data-field="filenameRule">
          <label for="edit-assignment-filename-rule">檔名規則</label>
          <input id="edit-assignment-filename-rule" name="filenameRule" value="${assignment.filenameRule ?? ""}" maxlength="240" placeholder="學號_姓名_作業名稱.pdf" />
          <span class="field-hint">支援「學號」「姓名」「作業名稱」三個替換欄位。</span>
        </div>
        <div class="field" data-field="penaltyRule">
          <label for="edit-assignment-penalty-rule">扣分規則</label>
          <textarea id="edit-assignment-penalty-rule" name="penaltyRule" maxlength="2000" placeholder="例如：每遲交一天扣 10 分">${assignment.penaltyRule ?? ""}</textarea>
        </div>
        <label class="settings-switch-row assignment-group-switch">
          <span>
            <strong>小組作業</strong>
            <small>組內資料只記錄在這份作業，不代表即時共同編輯。</small>
          </span>
          <input type="checkbox" name="isGroupAssignment" data-group-toggle ${assignment.isGroupAssignment ? raw("checked") : ""} aria-controls="assignment-group-fields" aria-expanded="${Boolean(assignment.isGroupAssignment)}" />
        </label>
        <div id="assignment-group-fields" class="assignment-group-fields form-grid" data-group-fields ${assignment.isGroupAssignment ? "" : raw("hidden")}>
          <div class="field" data-field="internalDueDate">
            <label for="edit-assignment-internal-date">組內截止日期</label>
            <input id="edit-assignment-internal-date" name="internalDueDate" type="date" value="${assignment.internalDueDate ?? ""}" />
            <span class="field-error" data-error="internalDueDate"></span>
          </div>
          <div class="field" data-field="internalDueTime">
            <label for="edit-assignment-internal-time">組內截止時間</label>
            <input id="edit-assignment-internal-time" name="internalDueTime" type="time" value="${assignment.internalDueTime ?? ""}" />
          </div>
          <div class="field">
            <label for="edit-assignment-team-name">小組名稱</label>
            <input id="edit-assignment-team-name" name="groupTeamName" value="${group.teamName ?? ""}" maxlength="120" />
          </div>
          <div class="field">
            <label for="edit-assignment-members">組員（每行一位）</label>
            <textarea id="edit-assignment-members" name="groupMembers" maxlength="6000" placeholder="王小明&#10;陳小海">${(group.members ?? []).map((member) => member.name).join("\n")}</textarea>
          </div>
          <div class="field">
            <label for="edit-assignment-division">分工摘要</label>
            <textarea id="edit-assignment-division" name="groupDivision" class="textarea-large" maxlength="5000" placeholder="記錄每位組員負責的內容">${group.divisionOfWork ?? ""}</textarea>
            <span class="field-hint">專案子任務可另外指定負責人，不會建立假的即時協作狀態。</span>
          </div>
          <div class="field" data-field="groupMeetingDate">
            <label for="edit-assignment-meeting-date">下次會議日期</label>
            <input id="edit-assignment-meeting-date" name="groupMeetingDate" type="date" value="${group.meetingDate ?? ""}" />
            <span class="field-error" data-error="groupMeetingDate"></span>
          </div>
          <div class="field">
            <label for="edit-assignment-meeting-time">下次會議時間</label>
            <input id="edit-assignment-meeting-time" name="groupMeetingTime" type="time" value="${group.meetingTime ?? ""}" />
          </div>
          <div class="field" data-field="groupSharedUrl">
            <label for="edit-assignment-group-url">小組共用網址</label>
            <input id="edit-assignment-group-url" name="groupSharedUrl" type="url" inputmode="url" value="${shared.url ?? ""}" placeholder="https://" />
            <span class="field-error" data-error="groupSharedUrl"></span>
          </div>
        </div>
      </div>
    </details>
  `);
}

export function renderAssignmentEdit(root, assignmentId) {
  const assignment = getAssignment(assignmentId);
  if (!guardEntity(assignment, {
    entityType: "作業",
    location: "作業 → 編輯",
    blockedAction: "編輯作業",
    fallback: "返回作業列表重新選擇；未儲存內容不會覆蓋其他作業。",
  })) {
    setHTML(root, missingEntityPage({
      title: "無法編輯作業",
      heading: "這份作業不存在",
      description: "它可能已被刪除，因此無法儲存修改。原有其他作業不受影響。",
      fallback: "/assignments",
      actionLabel: "返回作業列表",
    }));
    return;
  }
  const course = getCourse(assignment.courseId);
  const due = splitDueAt(assignment.dueAt);
  let selectedCourseId = assignment.courseId;
  let dirty = false;
  let submitting = false;

  setHTML(
    root,
    html`
      <div class="page editor-page assignment-editor-page">
        <header class="editor-header">
          <button class="text-button" type="button" data-editor-cancel>取消</button>
          <h1>編輯作業</h1>
          <button class="text-button" type="submit" form="assignment-edit-form" data-editor-save>儲存</button>
        </header>

        <form id="assignment-edit-form" class="editor-form" novalidate>
          <details class="editor-section" open>
            <summary>基本資料</summary>
            <div class="editor-section-body form-grid">
              <div class="field" data-field="title">
                <label for="edit-assignment-title">作業名稱</label>
                <input id="edit-assignment-title" name="title" value="${assignment.title}" maxlength="${FORM_LIMITS.assignmentTitle}" required />
                <span class="field-error" data-error="title"></span>
                <span class="field-hint" data-count="title">${assignment.title.length}／${FORM_LIMITS.assignmentTitle}</span>
                <span class="field-warning" data-warning="title"></span>
              </div>
              <div class="field" data-field="courseId">
                <span class="field-label">課程</span>
                <input type="hidden" name="courseId" value="${selectedCourseId}" />
                <button class="picker-button" type="button" data-open-course-picker style="${courseStyle(course)}">
                  <span class="course-dot" aria-hidden="true"></span>
                  <span data-course-picker-label>${course?.name ?? "選擇課程"}</span>
                  <span aria-hidden="true">›</span>
                </button>
                <span class="field-error" data-error="courseId"></span>
              </div>
              <div class="date-settings card">
                <label class="date-setting-row field" data-field="dueDate" for="edit-assignment-date">
                  <span>截止日期</span>
                  <input id="edit-assignment-date" type="date" name="dueDate" value="${due.date}" aria-label="截止日期，可不設定" />
                  <span class="date-setting-value" data-date-setting-value aria-hidden="true"></span>
                  <span class="field-error" data-error="dueDate"></span>
                  <span class="date-setting-chevron" aria-hidden="true">›</span>
                </label>
                <label class="date-setting-row field" for="edit-assignment-time">
                  <span>截止時間</span>
                  <input id="edit-assignment-time" type="time" name="dueTime" value="${due.time}" aria-label="截止時間，可不設定" ${due.date ? "" : raw("disabled")} />
                  <span class="date-setting-value" data-date-setting-value aria-hidden="true"></span>
                  <span class="date-setting-chevron" aria-hidden="true">›</span>
                </label>
              </div>
              <div class="field" data-field="description">
                <span class="field-label">狀態</span>
                ${radioGroup("status", ["未開始", "進行中", "已完成"], assignment.status)}
              </div>
              <div class="field" data-field="notes">
                <span class="field-label">優先度</span>
                ${radioGroup("priority", ["低", "中", "高"], assignment.priority)}
              </div>
              <div class="field">
                <label for="edit-assignment-description">說明</label>
                <textarea id="edit-assignment-description" name="description" class="textarea-large" maxlength="${FORM_LIMITS.description}">${assignment.description}</textarea>
                <span class="field-error" data-error="description"></span>
                <span class="field-hint" data-count="description">${assignment.description.length}／${FORM_LIMITS.description}</span>
              </div>
            </div>
          </details>

          ${assignmentDeliveryFields(assignment)}

          <details class="editor-section">
            <summary>
              <span>子任務</span>
              <span class="editor-section-count">${assignment.subtasks.length} 項</span>
              <span class="editor-section-chevron" aria-hidden="true">›</span>
            </summary>
            <div class="editor-section-body">
              ${listEditor({
                name: "subtasks",
                title: "子任務",
                items: assignment.subtasks,
                addLabel: "新增子任務",
              })}
            </div>
          </details>

          <details class="editor-section">
            <summary>
              <span>交付清單</span>
              <span class="editor-section-count">${assignment.deliverables.length} 項</span>
              <span class="editor-section-chevron" aria-hidden="true">›</span>
            </summary>
            <div class="editor-section-body">
              ${listEditor({
                name: "deliverables",
                title: "交付項目",
                items: assignment.deliverables,
                addLabel: "新增交付項目",
              })}
            </div>
          </details>

          <details class="editor-section">
            <summary>
              <span>老師要求</span>
              <span class="editor-section-count">${assignment.teacherRequirements.length} 項</span>
              <span class="editor-section-chevron" aria-hidden="true">›</span>
            </summary>
            <div class="editor-section-body">
              ${listEditor({
                name: "requirements",
                title: "老師要求",
                items: assignment.teacherRequirements,
                addLabel: "新增老師要求",
              })}
            </div>
          </details>

          <details class="editor-section">
            <summary>
              <span>評分重點</span>
              <span class="editor-section-count">${assignment.gradingCriteria.length} 項</span>
              <span class="editor-section-chevron" aria-hidden="true">›</span>
            </summary>
            <div class="editor-section-body">
              ${listEditor({
                name: "criteria",
                title: "評分重點",
                items: assignment.gradingCriteria,
                addLabel: "新增評分重點",
              })}
            </div>
          </details>

          <details class="editor-section">
            <summary>
              <span>資源與備註</span>
              <span class="editor-section-count">${assignment.resources.length + (assignment.notes ? 1 : 0)} 項</span>
              <span class="editor-section-chevron" aria-hidden="true">›</span>
            </summary>
            <div class="editor-section-body form-grid">
              <div class="field" data-field="resourceUrl">
                <label for="edit-assignment-resource">資源連結</label>
                <input
                  id="edit-assignment-resource"
                  type="url"
                  name="resourceUrl"
                  value="${assignment.resources.find((item) => item.kind !== "attachment" && item.url)?.url ?? ""}"
                  placeholder="https://"
                  inputmode="url"
                />
                <span class="field-error" data-error="resourceUrl"></span>
              </div>
              <div class="field" data-field="attachments">
                <span class="field-label">附件與檔案資訊</span>
                ${attachmentEditor(assignment.resources.filter((item) => item.kind === "attachment"))}
              </div>
              <div class="field">
                <label for="edit-assignment-notes">備註</label>
                <textarea id="edit-assignment-notes" name="notes" class="textarea-large" maxlength="${FORM_LIMITS.notes}">${assignment.notes}</textarea>
                <span class="field-error" data-error="notes"></span>
                <span class="field-hint" data-count="notes">${assignment.notes.length}／${FORM_LIMITS.notes}</span>
              </div>
            </div>
          </details>

          <section class="danger-zone" aria-labelledby="danger-zone-title">
            <h2 id="danger-zone-title">危險操作</h2>
            <p>刪除後會一併移除這份作業的子任務與交付項目。</p>
            <button class="button ghost danger-text" type="button" data-delete-assignment>刪除作業</button>
          </section>
        </form>
      </div>
    `,
  );

  const form = qs("#assignment-edit-form", root);
  bindDateSettingRows(form);
  const dueDateInput = qs("[name='dueDate']", form);
  const dueTimeInput = qs("[name='dueTime']", form);
  dueDateInput.addEventListener("change", () => {
    dueTimeInput.disabled = !dueDateInput.value;
    if (!dueDateInput.value) {
      dueTimeInput.value = "";
      dueTimeInput.dispatchEvent(new Event("input", { bubbles: false }));
    }
  });
  const saveButton = qs("[data-editor-save]", root);
  const cleanup = () => {
    setNavigationGuard(null);
    setBeforeUnload(false);
  };
  const markDirty = () => {
    if (dirty) return;
    dirty = true;
    setBeforeUnload(true);
  };
  const requestLeave = (proceed) => {
    if (!dirty) {
      cleanup();
      proceed();
      return;
    }
    openConfirm({
      title: "放棄尚未儲存的變更？",
      message: `「${assignment.title}」目前的編輯內容不會保留。`,
      confirmLabel: "放棄變更",
      danger: true,
      cancelLabel: "繼續編輯",
      onConfirm: () => {
        dirty = false;
        cleanup();
        proceed();
      },
    });
  };
  setNavigationGuard(requestLeave);

  form.addEventListener("input", (event) => {
    markDirty();
    const name = event.target.name;
    const limits = {
      title: FORM_LIMITS.assignmentTitle,
      description: FORM_LIMITS.description,
      notes: FORM_LIMITS.notes,
    };
    if (limits[name]) {
      qs(`[data-count="${name}"]`, form).textContent = `${event.target.value.length}／${limits[name]}`;
    }
    const field = event.target.closest(".field");
    field?.classList.remove("has-error");
    const error = field?.querySelector(".field-error");
    if (error) error.textContent = "";
  });
  form.addEventListener("change", markDirty);
  qs("[data-editor-cancel]", root).addEventListener("click", () => back(`/assignments/${assignment.id}`));
  qs("[data-open-course-picker]", form).addEventListener("click", () => {
    openCoursePicker({
      selectedId: selectedCourseId,
      onSelect: (selected) => {
        if (!selected) return;
        selectedCourseId = selected.id;
        qs("[name='courseId']", form).value = selected.id;
        qs("[data-course-picker-label]", form).textContent = selected.name;
        qs("[data-open-course-picker]", form).style.setProperty("--course-color", `var(--course-${selected.color})`);
        markDirty();
      },
    });
  });
  const groupToggle = qs("[data-group-toggle]", form);
  const groupFields = qs("[data-group-fields]", form);
  groupToggle?.addEventListener("change", () => {
    groupFields.hidden = !groupToggle.checked;
    groupToggle.setAttribute("aria-expanded", String(groupToggle.checked));
    markDirty();
    if (groupToggle.checked) qs("[name='internalDueDate']", groupFields)?.focus();
  });

  qsa("[data-list-editor]", form).forEach((editor) => {
    const labels = {
      subtasks: "子任務",
      deliverables: "交付項目",
      requirements: "老師要求",
      criteria: "評分重點",
    };
    qs("[data-list-add]", editor).addEventListener("click", () => {
      addEditorRow(editor, labels[editor.dataset.listEditor]);
      markDirty();
    });
    editor.addEventListener("click", (event) => {
      const presetButton = event.target.closest("[data-delivery-preset]");
      if (presetButton) {
        const existing = qsa("[data-list-input]", editor)
          .some((input) => input.value.trim() === presetButton.dataset.deliveryPreset);
        if (!existing) {
          const items = qs("[data-list-items]", editor);
          const holder = document.createElement("div");
          setHTML(holder, html`${editorRow({
            id: uid("draft"),
            title: presetButton.dataset.deliveryPreset,
          }, "交付項目")}`);
          items.append(holder.firstElementChild);
          markDirty();
        }
        return;
      }
      const button = event.target.closest("[data-list-delete]");
      if (!button) return;
      button.closest("[data-list-row]").remove();
      markDirty();
    });
  });
  const attachmentsEditor = qs("[data-attachment-editor]", form);
  qs("[data-attachment-add]", attachmentsEditor)?.addEventListener("click", () => {
    const holder = document.createElement("div");
    setHTML(holder, html`${attachmentEditorRow({ id: uid("attachment"), provider: "file-info" })}`);
    const row = holder.firstElementChild;
    qs("[data-attachment-items]", attachmentsEditor).append(row);
    qs("[data-attachment-name]", row).focus();
    markDirty();
  });
  attachmentsEditor?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-attachment-delete]");
    if (!button) return;
    button.closest("[data-attachment-row]")?.remove();
    markDirty();
  });

  qs("[data-delete-assignment]", form).addEventListener("click", () => {
    openConfirm({
      title: `刪除「${assignment.title}」？`,
      message: "這份作業、子任務與交付清單會移到垃圾桶，可稍後復原。",
      confirmLabel: "刪除作業",
      danger: true,
      onConfirm: async () => {
        const result = await runOperation({
          key: `assignment:delete:${assignment.id}`,
          label: "刪除作業",
          location: `作業 → ${assignment.title} → 編輯`,
          blockedAction: "將作業移到垃圾桶",
          reason: "作業目前無法安全移到垃圾桶",
          recommendation: "作業與表單內容仍保留；請稍後再試。",
          severity: "錯誤",
          execute: () => deleteAssignment(assignment.id),
        });
        if (result.ok && result.value) {
          dirty = false;
          cleanup();
          navigate("/assignments", { replace: true, bypassGuard: true });
          showToast("作業已移到垃圾桶");
        }
      },
    });
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (submitting) return;
    qsa("[data-error]", form).forEach((element) => {
      element.textContent = "";
    });
    const values = Object.fromEntries(new FormData(form).entries());
    const validation = validateAssignmentValues(values, {
      courses: getState().courses,
      assignments: getState().assignments,
      assignmentId: assignment.id,
    });
    const { errors } = validation;
    qs("[data-warning='title']", form).textContent = validation.warnings.title || "";
    if (Object.keys(errors).length) {
      Object.entries(errors).forEach(([name, message]) => {
        const error = qs(`[data-error="${name}"]`, form);
        if (error) error.textContent = message;
        qs(`[data-field="${name}"]`, form)?.classList.add("has-error");
      });
      qs(`[name="${Object.keys(errors)[0]}"]`, form)?.focus();
      reportFormValidation({
        result: validation,
        title: "作業編輯頁無法儲存",
        location: `作業 → ${assignment.title} → 編輯`,
        blockedAction: "儲存修改",
        recommendation: errors.dueDate === "截止日期早於目前日期"
          ? "重新確認日期後再儲存"
          : "修正標示欄位後再儲存；目前輸入會保留。",
      });
      return;
    }

    const deliveryDraft = collectItems(form, "deliverables", assignment.deliverables);
    let deliveryDetails;
    let resourceUrl = "";
    let attachments = [];
    try {
      deliveryDetails = normalizeAssignmentDelivery({
        ...values,
        dueAt: values.dueDate
          ? `${values.dueDate}${values.dueTime ? `T${values.dueTime}` : ""}`
          : "",
        isGroupAssignment: Boolean(groupToggle?.checked),
        groupDetails: {
          teamName: values.groupTeamName,
          membersText: values.groupMembers,
          divisionOfWork: values.groupDivision,
          meetingDate: values.groupMeetingDate,
          meetingTime: values.groupMeetingTime,
          sharedUrl: values.groupSharedUrl,
          sharedLinks: assignment.groupDetails?.sharedLinks,
        },
      }, assignment);
      resourceUrl = normalizedExternalUrl(values.resourceUrl, {
        field: "resourceUrl",
        label: "資源網址",
      });
      attachments = collectAttachments(form);
    } catch (error) {
      const isAttachmentError = !(error instanceof DeliveryValidationError)
        && /附件|檔案大小/.test(String(error?.message ?? ""));
      const fieldName = error instanceof DeliveryValidationError
        ? error.field
        : isAttachmentError
          ? "attachments"
          : "deliverySpecification";
      const errorElement = qs(`[data-error="${fieldName}"]`, form);
      if (errorElement) errorElement.textContent = error.message;
      qs(`[data-field="${fieldName}"]`, form)?.classList.add("has-error");
      qs(`[name="${fieldName}"]`, form)?.focus();
      reportFormValidation({
        result: { errors: { [fieldName]: error.message }, warnings: {} },
        title: "作業編輯頁無法儲存",
        location: `作業 → ${assignment.title} → 編輯 → 交付管理`,
        blockedAction: "儲存交付與小組設定",
        recommendation: "修正標示欄位後再儲存；目前輸入會保留。",
      });
      return;
    }
    const incompleteDeliveries = pendingDeliverables({ deliverables: deliveryDraft });
    if (values.status === "已完成"
      && incompleteDeliveries.length
      && form.dataset.deliveryCompletionConfirmed !== "true") {
      openConfirm({
        title: `仍有 ${incompleteDeliveries.length} 項交付未完成`,
        message: `「${incompleteDeliveries.slice(0, 3).map((item) => item.title).join("、")}」${incompleteDeliveries.length > 3 ? "等項目" : ""}尚未備妥。仍可確認完成整份作業。`,
        confirmLabel: "仍要標記完成",
        cancelLabel: "返回檢查",
        onConfirm: () => {
          form.dataset.deliveryCompletionConfirmed = "true";
          form.requestSubmit();
        },
      });
      return;
    }
    delete form.dataset.deliveryCompletionConfirmed;
    submitting = true;
    const resources = resourceUrl
      ? [{
          id: assignment.resources.find((item) => item.kind !== "attachment" && item.url)?.id,
          title: assignment.resources.find((item) => item.kind !== "attachment" && item.url)?.title ?? "作業資源",
          url: resourceUrl,
          kind: "link",
        }]
      : [];
    const result = await withPendingButton(saveButton, "儲存中…", () => runOperation({
      key: `assignment:update:${assignment.id}`,
      label: "儲存作業",
      location: `作業 → ${assignment.title} → 編輯`,
      blockedAction: "儲存修改",
      reason: "作業資料目前無法安全寫入本機資料庫",
      recommendation: "目前輸入仍保留在編輯頁；請稍後再試。",
      execute: () => updateAssignment(assignment.id, {
        ...values,
        title: values.title.trim(),
        dueTime: values.dueTime,
        description: values.description.trim(),
        notes: values.notes.trim(),
        ...deliveryDetails,
        subtasks: collectItems(form, "subtasks", assignment.subtasks),
        deliverables: deliveryDraft,
        teacherRequirements: collectItems(form, "requirements"),
        gradingCriteria: collectItems(form, "criteria"),
        resources: [
          ...assignment.resources.filter((item) => ["reminder", "unknown"].includes(item.blockType)),
          ...resources,
        ],
        attachments,
      }),
    }));
    const success = result.ok && Boolean(result.value);

    if (!success) {
      submitting = false;
      showToast("作業編輯頁無法儲存，輸入內容已保留");
      return;
    }
    dirty = false;
    cleanup();
    showToast("作業已更新");
    if (previousRoute() === `#/assignments/${assignment.id}`) back(`/assignments/${assignment.id}`);
    else navigate(`/assignments/${assignment.id}`, { replace: true, bypassGuard: true });
  });
}
