import { showToast } from "../components/feedback.js";
import { bindDateSettingRows } from "../components/ui.js";
import {
  FORM_LIMITS,
  reportFormValidation,
  validateAssignmentValues,
} from "../diagnostics/validation.js";
import { runOperation, withPendingButton } from "../diagnostics/operations.js";
import { createAssignment } from "../data/durable-actions.js";
import { navigate } from "../router.js";
import { getCourse, getState } from "../state.js";
import { html, qs, qsa } from "../utils/dom.js";
import { openCoursePicker } from "./course-picker.js";
import { closeSheet, openConfirm, openSheet } from "./sheet.js";

function valuesFromForm(form) {
  return Object.fromEntries(new FormData(form).entries());
}

export function openAssignmentForm({
  assignmentId = null,
  preselectedCourseId = "",
  onSaved = null,
} = {}) {
  if (assignmentId) {
    navigate(`/assignments/${assignmentId}/edit`);
    return;
  }

  const { courses } = getState();
  const defaultDeadline = getState().preferences.defaultDeadline ?? "23:59";
  let selectedCourseId = preselectedCourseId || courses[0]?.id || "";
  let dirty = false;
  let submitting = false;

  const body = html`
    <form id="assignment-form" class="form-grid quick-assignment-form" novalidate>
      <div class="field" data-field="title">
        <label for="assignment-title">作業名稱</label>
        <input id="assignment-title" name="title" maxlength="${FORM_LIMITS.assignmentTitle}" autocomplete="off" autofocus required />
        <span class="field-error" data-error="title"></span>
        <span class="field-hint" data-count="title">0／${FORM_LIMITS.assignmentTitle}</span>
        <span class="field-warning" data-warning="title"></span>
      </div>

      <div class="field" data-field="courseId">
        <span class="field-label">課程</span>
        <input type="hidden" name="courseId" value="${selectedCourseId}" />
        <button class="picker-button" type="button" data-open-course-picker>
          <span data-course-picker-label>${getCourse(selectedCourseId)?.name ?? "選擇課程"}</span>
          <span aria-hidden="true">›</span>
        </button>
        <span class="field-error" data-error="courseId"></span>
      </div>

      <div class="date-settings card">
        <label class="date-setting-row field" data-field="dueDate" for="assignment-date">
          <span>截止日期</span>
          <input id="assignment-date" type="date" name="dueDate" value="" aria-label="截止日期，可不設定" />
          <span class="date-setting-value" data-date-setting-value aria-hidden="true"></span>
          <span class="field-error" data-error="dueDate"></span>
          <span class="date-setting-chevron" aria-hidden="true">›</span>
        </label>
        <label class="date-setting-row field" for="assignment-time">
          <span>截止時間</span>
          <input id="assignment-time" type="time" name="dueTime" value="" aria-label="截止時間，可不設定" disabled />
          <span class="date-setting-value" data-date-setting-value aria-hidden="true"></span>
          <span class="date-setting-chevron" aria-hidden="true">›</span>
        </label>
      </div>
    </form>
  `;

  const footer = html`
    <button class="button secondary" type="button" data-form-cancel>取消</button>
    <button class="button primary" type="submit" form="assignment-form" data-form-submit>新增作業</button>
  `;

  const requestClose = () => {
    if (!dirty) {
      closeSheet();
      return;
    }
    openConfirm({
      title: "放棄尚未儲存的內容？",
      message: "目前輸入的作業內容不會保留。",
      confirmLabel: "放棄變更",
      danger: true,
      cancelLabel: "繼續編輯",
      onConfirm: () => closeSheet(),
    });
  };

  const sheet = openSheet({
    title: "快速新增作業",
    body,
    footer,
    onRequestClose: requestClose,
  });
  const form = qs("#assignment-form", sheet);
  bindDateSettingRows(form);
  const submit = qs("[data-form-submit]", sheet.parentElement);
  const dueDateInput = qs("[name='dueDate']", form);
  const dueTimeInput = qs("[name='dueTime']", form);

  const syncTimeAvailability = () => {
    const hasDate = Boolean(dueDateInput.value);
    dueTimeInput.disabled = !hasDate;
    if (!hasDate) dueTimeInput.value = "";
    else if (!dueTimeInput.value && defaultDeadline) dueTimeInput.value = defaultDeadline;
    dueTimeInput.dispatchEvent(new Event("input", { bubbles: false }));
  };
  dueDateInput.addEventListener("change", syncTimeAvailability);

  form.addEventListener("input", (event) => {
    dirty = true;
    const field = event.target.closest(".field");
    field?.classList.remove("has-error");
    const error = field?.querySelector(".field-error");
    if (error) error.textContent = "";
    if (event.target.name === "title") {
      qs("[data-count='title']", form).textContent =
        `${event.target.value.length}／${FORM_LIMITS.assignmentTitle}`;
    }
  });
  qs("[data-form-cancel]", sheet.parentElement).addEventListener("click", requestClose);
  qs("[data-open-course-picker]", form).addEventListener("click", () => {
    openCoursePicker({
      selectedId: selectedCourseId,
      onSelect: (course) => {
        if (!course) return;
        selectedCourseId = course.id;
        qs("[name='courseId']", form).value = course.id;
        qs("[data-course-picker-label]", form).textContent = course.name;
        qs("[data-field='courseId']", form).classList.remove("has-error");
        qs("[data-error='courseId']", form).textContent = "";
        dirty = true;
      },
    });
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (submitting) return;
    qsa(".field", form).forEach((field) => field.classList.remove("has-error"));
    qsa("[data-error]", form).forEach((error) => {
      error.textContent = "";
    });

    const values = valuesFromForm(form);
    const validation = validateAssignmentValues(values, {
      courses: getState().courses,
      assignments: getState().assignments,
    });
    const { errors } = validation;
    qs("[data-warning='title']", form).textContent = validation.warnings.title || "";

    if (Object.keys(errors).length) {
      Object.entries(errors).forEach(([name, message]) => {
        qs(`[data-field="${name}"]`, form)?.classList.add("has-error");
        const error = qs(`[data-error="${name}"]`, form);
        if (error) error.textContent = message;
      });
      qs(`[name="${Object.keys(errors)[0]}"]`, form)?.focus();
      reportFormValidation({
        result: validation,
        title: "新增作業無法建立",
        location: "作業 → 快速新增",
        blockedAction: "建立作業",
      });
      return;
    }

    const save = async () => {
      submitting = true;
      const result = await withPendingButton(submit, "新增中…", () => runOperation({
        key: "assignment:create:quick",
        label: "新增作業",
        issueType: "assignment-create-failed",
        location: "作業 → 快速新增",
        blockedAction: "建立作業",
        reason: "作業無法寫入這台裝置",
        recommendation: "輸入內容仍保留；請確認儲存空間後重試。",
        routeSensitive: false,
        execute: () => createAssignment({
          title: values.title,
          courseId: values.courseId,
          dueDate: values.dueDate,
          dueTime: values.dueTime,
          priority: "中",
          status: "未開始",
          description: "",
          subtasks: [],
          deliverables: [],
          teacherRequirements: [],
          gradingCriteria: [],
          resources: [],
          notes: "",
        }),
      }));
      if (!result.ok || !result.value) {
        submitting = false;
        showToast("目前無法新增作業，輸入內容仍保留");
        return;
      }
      dirty = false;
      closeSheet(() => {
        showToast("作業已新增");
        onSaved?.(result.value);
      });
    };
    if (values.dueDate) {
      const label = new Intl.DateTimeFormat("zh-TW", {
        year: "numeric",
        month: "long",
        day: "numeric",
        weekday: "long",
      }).format(new Date(`${values.dueDate}T12:00:00`));
      openConfirm({
        title: "確認截止日期",
        message: `${label}${values.dueTime ? ` ${values.dueTime}` : "，未設定時間"}。確認後才會建立作業。`,
        confirmLabel: "確認並新增",
        cancelLabel: "返回修改",
        onConfirm: save,
      });
      return;
    }
    await save();
  });
}
