import { showToast } from "../components/feedback.js";
import { getAssignment, getState, saveAssignment } from "../state.js";
import { toLocalISO } from "../utils/date.js";
import { html, qs, qsa, raw } from "../utils/dom.js";
import { closeSheet, openConfirm, openSheet } from "./sheet.js";

function splitDateTime(dateTime, fallbackTime) {
  if (!dateTime) return { date: toLocalISO(new Date()), time: fallbackTime };
  const [date, time = fallbackTime] = dateTime.split("T");
  return { date, time };
}

function lines(value) {
  return value
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

function draftFromForm(form) {
  const data = new FormData(form);
  return Object.fromEntries(data.entries());
}

function option(value, current) {
  return raw(html`<option value="${value}" ${value === current ? raw("selected") : ""}>${value}</option>`);
}

export function openAssignmentForm({
  assignmentId = null,
  preselectedCourseId = "",
  onSaved = null,
  draft = null,
} = {}) {
  const { courses, settings } = getState();
  const assignment = assignmentId ? getAssignment(assignmentId) : null;
  const due = splitDateTime(assignment?.dueAt, settings.defaultDeadline);
  const initial = {
    title: draft?.title ?? assignment?.title ?? "",
    courseId: draft?.courseId ?? assignment?.courseId ?? preselectedCourseId,
    dueDate: draft?.dueDate ?? due.date,
    dueTime: draft?.dueTime ?? due.time,
    priority: draft?.priority ?? assignment?.priority ?? "中",
    status: draft?.status ?? assignment?.status ?? "未開始",
    description: draft?.description ?? assignment?.description ?? "",
    subtasks: draft?.subtasks ?? assignment?.subtasks.map((task) => task.title).join("\n") ?? "",
    deliverables: draft?.deliverables ?? assignment?.deliverables.map((item) => item.title).join("\n") ?? "",
    teacherRequirements: draft?.teacherRequirements ?? assignment?.teacherRequirements.join("\n") ?? "",
    gradingCriteria: draft?.gradingCriteria ?? assignment?.gradingCriteria.join("\n") ?? "",
    resourceUrl: draft?.resourceUrl ?? assignment?.resources[0]?.url ?? "",
    notes: draft?.notes ?? assignment?.notes ?? "",
  };

  let dirty = Boolean(draft);
  const body = html`
    <form id="assignment-form" class="form-grid" novalidate>
      <div class="field" data-field="title">
        <label for="assignment-title">作業名稱</label>
        <input id="assignment-title" name="title" value="${initial.title}" autocomplete="off" autofocus required />
        <span class="field-error" data-error="title"></span>
      </div>

      <div class="field" data-field="courseId">
        <label for="assignment-course">所屬課程</label>
        <select id="assignment-course" name="courseId" required>
          <option value="">選擇課程</option>
          ${courses.map((course) => raw(html`<option value="${course.id}" ${course.id === initial.courseId ? raw("selected") : ""}>${course.name}</option>`))}
        </select>
        <span class="field-error" data-error="courseId"></span>
      </div>

      <div class="field-row">
        <div class="field" data-field="dueDate">
          <label for="assignment-date">截止日期</label>
          <input id="assignment-date" type="date" name="dueDate" value="${initial.dueDate}" required />
          <span class="field-error" data-error="dueDate"></span>
        </div>
        <div class="field">
          <label for="assignment-time">截止時間</label>
          <input id="assignment-time" type="time" name="dueTime" value="${initial.dueTime}" />
          <span class="field-error"></span>
        </div>
      </div>

      <details class="more-settings" ${draft ? raw("open") : ""}>
        <summary>更多設定</summary>
        <div class="more-fields">
          <div class="field-row">
            <div class="field">
              <label for="assignment-priority">優先度</label>
              <select id="assignment-priority" name="priority">
                ${["低", "中", "高"].map((value) => option(value, initial.priority))}
              </select>
            </div>
            <div class="field">
              <label for="assignment-status">狀態</label>
              <select id="assignment-status" name="status">
                ${["未開始", "進行中", "已完成"].map((value) => option(value, initial.status))}
              </select>
            </div>
          </div>
          <div class="field">
            <label for="assignment-description">說明</label>
            <textarea id="assignment-description" name="description" placeholder="這份作業要完成什麼？">${initial.description}</textarea>
          </div>
          <div class="field">
            <label for="assignment-subtasks">子任務（每行一項）</label>
            <textarea id="assignment-subtasks" name="subtasks" placeholder="蒐集資料&#10;完成草稿">${initial.subtasks}</textarea>
          </div>
          <div class="field">
            <label for="assignment-deliverables">交付清單（每行一項）</label>
            <textarea id="assignment-deliverables" name="deliverables" placeholder="PDF 檔案&#10;實體模型">${initial.deliverables}</textarea>
          </div>
          <div class="field">
            <label for="assignment-requirements">老師要求（每行一項）</label>
            <textarea id="assignment-requirements" name="teacherRequirements">${initial.teacherRequirements}</textarea>
          </div>
          <div class="field">
            <label for="assignment-grading">評分重點（每行一項）</label>
            <textarea id="assignment-grading" name="gradingCriteria">${initial.gradingCriteria}</textarea>
          </div>
          <div class="field">
            <label for="assignment-resource">資源連結</label>
            <input id="assignment-resource" type="url" name="resourceUrl" value="${initial.resourceUrl}" placeholder="https://" inputmode="url" />
          </div>
          <div class="field">
            <label for="assignment-notes">備註</label>
            <textarea id="assignment-notes" name="notes">${initial.notes}</textarea>
          </div>
        </div>
      </details>
    </form>
  `;

  const footer = html`
    <button class="button secondary" type="button" data-form-cancel>取消</button>
    <button class="button primary" type="submit" form="assignment-form">${assignment ? "儲存變更" : "新增作業"}</button>
  `;

  let form;
  const requestClose = () => {
    if (!dirty) {
      closeSheet();
      return;
    }
    const currentDraft = draftFromForm(form);
    openConfirm({
      title: "放棄尚未儲存的內容？",
      message: "目前輸入的變更不會保留。",
      confirmLabel: "放棄變更",
      danger: true,
      cancelLabel: "繼續編輯",
      onConfirm: () => closeSheet(),
      onCancel: () => openAssignmentForm({ assignmentId, preselectedCourseId, onSaved, draft: currentDraft }),
    });
  };

  const sheet = openSheet({
    title: assignment ? "編輯作業" : "新增作業",
    body,
    footer,
    onRequestClose: requestClose,
  });
  form = qs("#assignment-form", sheet);

  form.addEventListener("input", (event) => {
    dirty = true;
    const field = event.target.closest(".field");
    field?.classList.remove("has-error");
    const error = field?.querySelector(".field-error");
    if (error) error.textContent = "";
  });

  qs("[data-form-cancel]", sheet.parentElement).addEventListener("click", requestClose);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    qsa(".field", form).forEach((field) => field.classList.remove("has-error"));
    qsa("[data-error]", form).forEach((error) => {
      error.textContent = "";
    });

    const values = draftFromForm(form);
    const errors = {};
    if (!values.title.trim()) errors.title = "請輸入作業名稱";
    if (!values.courseId) errors.courseId = courses.length ? "請選擇課程" : "請先建立一門課程";
    if (!values.dueDate) errors.dueDate = "請選擇截止日期";

    if (Object.keys(errors).length) {
      Object.entries(errors).forEach(([name, message]) => {
        qs(`[data-field="${name}"]`, form)?.classList.add("has-error");
        const error = qs(`[data-error="${name}"]`, form);
        if (error) error.textContent = message;
      });
      qs(`[name="${Object.keys(errors)[0]}"]`, form)?.focus();
      return;
    }

    const payload = {
      ...values,
      title: values.title.trim(),
      dueTime: values.dueTime || settings.defaultDeadline,
      description: values.description.trim(),
      subtasks: lines(values.subtasks),
      deliverables: lines(values.deliverables),
      teacherRequirements: lines(values.teacherRequirements),
      gradingCriteria: lines(values.gradingCriteria),
      resourceUrl: values.resourceUrl.trim(),
      notes: values.notes.trim(),
    };

    const savedId = saveAssignment(payload, assignmentId);
    dirty = false;
    closeSheet();
    showToast(assignment ? "作業已更新" : "作業已新增");
    onSaved?.(savedId);
  });
}
