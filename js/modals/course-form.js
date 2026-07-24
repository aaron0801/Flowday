import { showToast } from "../components/feedback.js";
import { saveCourse } from "../state.js";
import { html, qs, qsa } from "../utils/dom.js";
import { closeSheet, openSheet } from "./sheet.js";

export function openCourseForm({ onSaved = null } = {}) {
  const body = html`
    <form id="course-form" class="form-grid" novalidate>
      <div class="field" data-field="name">
        <label for="course-name">課程名稱</label>
        <input id="course-name" name="name" autocomplete="off" autofocus required />
        <span class="field-error" data-error="name"></span>
      </div>
      <div class="field">
        <label for="course-teacher">老師</label>
        <input id="course-teacher" name="teacher" autocomplete="off" placeholder="例如：林老師" />
      </div>
      <div class="field">
        <label for="course-color">識別色</label>
        <select id="course-color" name="color">
          <option value="blue">藍</option>
          <option value="green">綠</option>
          <option value="purple">紫</option>
          <option value="orange">橘</option>
          <option value="pink">粉</option>
          <option value="cyan">青</option>
          <option value="yellow">黃</option>
          <option value="gray">灰</option>
        </select>
      </div>
    </form>
  `;
  const footer = html`
    <button class="button secondary" type="button" data-course-cancel>取消</button>
    <button class="button primary" type="submit" form="course-form">新增課程</button>
  `;
  const sheet = openSheet({ title: "新增課程", body, footer });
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
    const id = saveCourse({ ...values, name: values.name.trim(), teacher: values.teacher.trim() || "尚未設定老師" });
    closeSheet();
    showToast("課程已新增");
    onSaved?.(id);
  });
}
