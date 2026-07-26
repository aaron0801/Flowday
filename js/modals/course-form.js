import { showToast } from "../components/feedback.js";
import { reportFormValidation, validateCourseValues } from "../diagnostics/validation.js";
import { createCourse, updateCourse } from "../data/durable-actions.js";
import { getCourse, getState } from "../state.js";
import { html, qs, qsa, raw } from "../utils/dom.js";
import { closeSheet, openSheet } from "./sheet.js";

export function openCourseForm({ courseId = null, onSaved = null } = {}) {
  const course = courseId ? getCourse(courseId) : null;
  const colors = ["blue", "green", "purple", "orange", "pink", "cyan", "yellow", "gray"];
  const body = html`
    <form id="course-form" class="form-grid" novalidate>
      <div class="field" data-field="name">
        <label for="course-name">課程名稱</label>
        <input id="course-name" name="name" value="${course?.name ?? ""}" autocomplete="off" autofocus required />
        <span class="field-error" data-error="name"></span>
      </div>
      <div class="field" data-field="teacher">
        <label for="course-teacher">老師</label>
        <input id="course-teacher" name="teacher" value="${course?.teacher ?? ""}" autocomplete="off" placeholder="例如：林老師" />
        <span class="field-error" data-error="teacher"></span>
      </div>
      <fieldset class="field color-field">
        <legend class="field-label">識別色</legend>
        <div class="color-options">
          ${colors.map((color) => raw(html`
            <label class="color-option" style="--course-color: var(--course-${color})">
              <input type="radio" name="color" value="${color}" ${color === (course?.color ?? "blue") ? raw("checked") : ""} />
              <span aria-hidden="true"></span>
              <span class="sr-only">${color}</span>
            </label>
          `))}
        </div>
      </fieldset>
    </form>
  `;
  const footer = html`
    <button class="button secondary" type="button" data-course-cancel>取消</button>
    <button class="button primary" type="submit" form="course-form">${course ? "儲存" : "新增課程"}</button>
  `;
  const sheet = openSheet({ title: course ? "編輯課程" : "新增課程", body, footer });
  const form = qs("#course-form", sheet);
  const submit = qs("[type='submit']", sheet.parentElement);
  let submitting = false;

  qs("[data-course-cancel]", sheet.parentElement).addEventListener("click", () => closeSheet());
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (submitting) return;
    qsa("[data-error]", form).forEach((element) => {
      element.textContent = "";
    });
    const values = Object.fromEntries(new FormData(form).entries());
    const validation = validateCourseValues(values, getState().courses, course?.id);
    if (!validation.valid) {
      Object.entries(validation.errors).forEach(([name, message]) => {
        qs(`[data-field='${name}']`, form)?.classList.add("has-error");
        const error = qs(`[data-error='${name}']`, form);
        if (error) error.textContent = message;
      });
      qs(`[name='${Object.keys(validation.errors)[0]}']`, form)?.focus();
      reportFormValidation({
        result: validation,
        title: course ? "課程編輯頁無法儲存" : "新增課程無法建立",
        location: course ? `課程 → ${course.name} → 編輯` : "課程 → 新增課程",
        blockedAction: course ? "儲存課程修改" : "建立課程",
      });
      return;
    }
    const normalized = {
      ...values,
      name: values.name.trim(),
      teacher: values.teacher.trim() || "尚未設定老師",
    };
    submitting = true;
    submit.disabled = true;
    submit.setAttribute("aria-busy", "true");
    submit.textContent = course ? "儲存中…" : "建立中…";
    let id = course?.id ?? null;
    let saved = false;
    try {
      if (course) saved = await updateCourse(course.id, normalized);
      else {
        id = await createCourse(normalized);
        saved = Boolean(id);
      }
    } catch {
      saved = false;
    }
    if (!saved) {
      submitting = false;
      submit.disabled = false;
      submit.removeAttribute("aria-busy");
      submit.textContent = course ? "儲存" : "新增課程";
      showToast("課程無法儲存，輸入內容已保留");
      return;
    }
    closeSheet(() => {
      showToast(course ? "課程已更新" : "課程已新增");
      onSaved?.(id);
    });
  });
}
