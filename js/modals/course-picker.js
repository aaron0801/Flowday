import { courseStyle } from "../components/ui.js";
import { getState } from "../state.js";
import { html, raw } from "../utils/dom.js";
import { closeSheet, openSheet } from "./sheet.js";

export function openCoursePicker({ selectedId = "", onSelect }) {
  const courses = getState().courses;
  const sheet = openSheet({
    title: "選擇課程",
    initialFocus: "title",
    body: courses.length
      ? html`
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
        `
      : html`<p>目前沒有課程，請先新增課程。</p>`,
    footer: html`<button class="button secondary full" type="button" data-course-picker-cancel>取消</button>`,
  });

  sheet.querySelectorAll("[data-course-option]").forEach((button) => {
    button.addEventListener("click", () => {
      const course = courses.find((item) => item.id === button.dataset.courseOption);
      closeSheet(() => onSelect?.(course));
    });
  });
  sheet.parentElement.querySelector("[data-course-picker-cancel]").addEventListener("click", () => closeSheet());
}
