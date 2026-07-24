import { showToast } from "../components/feedback.js";
import { createCourse, getCourse, updateCourse } from "../state.js";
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
      <div class="field">
        <label for="course-teacher">老師</label>
        <input id="course-teacher" name="teacher" value="${course?.teacher ?? ""}" autocomplete="off" placeholder="例如：林老師" />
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

  qs("[data-course-cancel]", sheet.parentElement).addEventListener("click", () => closeSheet());
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    qsa("[data-error]", form).forEach((element) => {
      element.textContent = "";
    });
    const values = Object.fromEntries(new FormData(form).entries());
    if (!values.name.trim()) {
      qs("[data-field='name']", form).classList.add("has-error");
      qs("[data-error='name']", form).textContent = "請輸入課程名稱";
      qs("[name='name']", form).focus();
      return;
    }
    const normalized = {
      ...values,
      name: values.name.trim(),
      teacher: values.teacher.trim() || "尚未設定老師",
    };
    const id = course ? course.id : createCourse(normalized);
    if (course) updateCourse(course.id, normalized);
    closeSheet(() => {
      showToast(course ? "課程已更新" : "課程已新增");
      onSaved?.(id);
    });
  });
}
