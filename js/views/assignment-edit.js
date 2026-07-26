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
  return raw(html`
    <div class="list-editor" data-list-editor="${name}">
      <div class="list-editor-items" data-list-items>
        ${items.map((item) => editorRow(item, title))}
      </div>
      <button class="button ghost list-add-button" type="button" data-list-add>＋ ${addLabel}</button>
    </div>
  `);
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
              <div class="field">
                <label for="edit-assignment-resource">資源連結</label>
                <input
                  id="edit-assignment-resource"
                  type="url"
                  name="resourceUrl"
                  value="${assignment.resources[0]?.url ?? ""}"
                  placeholder="https://"
                  inputmode="url"
                />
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
      const button = event.target.closest("[data-list-delete]");
      if (!button) return;
      button.closest("[data-list-row]").remove();
      markDirty();
    });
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

    submitting = true;
    const resources = values.resourceUrl.trim()
      ? [{
          id: assignment.resources[0]?.id,
          title: assignment.resources[0]?.title ?? "作業資源",
          url: values.resourceUrl.trim(),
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
        subtasks: collectItems(form, "subtasks", assignment.subtasks),
        deliverables: collectItems(form, "deliverables", assignment.deliverables),
        teacherRequirements: collectItems(form, "requirements"),
        gradingCriteria: collectItems(form, "criteria"),
        resources,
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
