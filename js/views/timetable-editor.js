import { icon } from "../components/icons.js";
import { backHeader, courseStyle } from "../components/ui.js";
import { openCourseForm } from "../modals/course-form.js";
import { flowdayRuntime } from "../platform/runtime.js";
import { getState } from "../state.js";
import { html, raw, setHTML } from "../utils/dom.js";

function activeRules() {
  return flowdayRuntime()?.repository?.list?.("course_schedule_rules")
    .filter((rule) => !rule.deleted_at) ?? [];
}

export function timetableEditorMarkup(courses = [], rules = []) {
  const ruleCountByCourse = new Map();
  rules.forEach((rule) => {
    ruleCountByCourse.set(rule.course_id, (ruleCountByCourse.get(rule.course_id) ?? 0) + 1);
  });
  return html`
    <div class="page timetable-editor-page">
      ${backHeader(
        "編輯課表",
        "/timetable",
        raw(html`<button class="text-button" type="button" data-timetable-add-course>新增課程</button>`),
      )}
      <p class="page-context-note">課表沿用帳號中的課程與上課規則；修改後會立即保存於本機並排入同步。</p>
      ${courses.length ? raw(html`
        <section class="page-section" aria-labelledby="timetable-courses-heading">
          <div class="section-heading">
            <h2 id="timetable-courses-heading">課程上課時間</h2>
            <span class="section-count">${courses.length} 門</span>
          </div>
          <div class="settings-group timetable-editor-list">
            ${courses.map((course) => {
              const count = ruleCountByCourse.get(course.id) ?? 0;
              return raw(html`
                <a class="settings-row timetable-editor-row" href="#/courses/${encodeURIComponent(course.id)}/schedule" style="${courseStyle(course)}">
                  <span class="course-dot" aria-hidden="true"></span>
                  <span class="settings-row-copy">
                    <strong>${course.name}</strong>
                    <small>${count ? `${count} 條上課規則` : "尚未設定上課時間"}</small>
                  </span>
                  <span class="settings-index-chevron" aria-hidden="true">›</span>
                </a>
              `);
            })}
          </div>
        </section>
      `) : raw(html`
        <div class="agenda-inline-empty">
          <span class="agenda-inline-empty-icon" aria-hidden="true">${raw(icon("courses"))}</span>
          <span><strong>還沒有課程</strong><small>先建立課程，再設定星期、節次與教室。</small></span>
          <button class="text-button" type="button" data-timetable-add-course>新增課程</button>
        </div>
      `)}
    </div>
  `;
}

export function renderTimetableEditor(root) {
  const paint = () => {
    const { courses } = getState();
    setHTML(root, timetableEditorMarkup(courses, activeRules()));
    root.querySelectorAll("[data-timetable-add-course]").forEach((button) => button.addEventListener("click", () => {
      openCourseForm({ onSaved: paint });
    }));
  };
  paint();
}
