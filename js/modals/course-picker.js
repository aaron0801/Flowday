import { courseStyle } from "../components/ui.js";
import { getCourse, getState } from "../state.js";
import { html, raw } from "../utils/dom.js";
import { closeSheet, openSheet } from "./sheet.js";
import { openCourseForm } from "./course-form.js";

export function openCoursePicker({ selectedId = "", onSelect }) {
  const courses = getState().courses;
  const sheet = openSheet({
    title: "選擇課程",
    initialFocus: "title",
    body: html`
      ${courses.length
        ? raw(html`
          <div class="option-list" role="listbox" aria-label="課程">
            ${courses.map((course) => raw(html`
              <button
                class="option-row"
                type="button"
                role="option"
                aria-selected="${course.id === selectedId ? "true" : "false"}"
                data-course-option="${course.id}"
                style="${courseStyle(course)}"
              >
                <span class="course-dot" aria-hidden="true"></span>
                <span>${course.name}</span>
                <span class="option-check" aria-hidden="true">${course.id === selectedId ? "✓" : ""}</span>
              </button>
            `))}
          </div>
        `)
        : raw(html`<p>目前沒有課程，可以直接在這裡建立。</p>`)}
      <button class="button ghost full course-picker-create" type="button" data-course-picker-create>
        ＋ 新增課程
      </button>
    `,
    footer: html`<button class="button secondary full" type="button" data-course-picker-cancel>取消</button>`,
  });

  sheet.querySelectorAll("[data-course-option]").forEach((button) => {
    button.addEventListener("click", () => {
      const course = courses.find((item) => item.id === button.dataset.courseOption);
      closeSheet(() => onSelect?.(course));
    });
  });
  sheet.querySelector("[data-course-picker-create]").addEventListener("click", () => {
    closeSheet(() => {
      openCourseForm({
        onSaved: (courseId) => {
          const course = getCourse(courseId);
          if (course) onSelect?.(course);
        },
      });
    });
  });
  sheet.parentElement.querySelector("[data-course-picker-cancel]").addEventListener("click", () => closeSheet());
}
