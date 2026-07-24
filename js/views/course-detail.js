import { icon } from "../components/icons.js";
import { assignmentCard, backHeader, courseStyle } from "../components/ui.js";
import { openAssignmentForm } from "../modals/assignment-form.js";
import { navigate } from "../router.js";
import { getCourse, getState } from "../state.js";
import { dueLabel } from "../utils/date.js";
import { html, qs, raw, setHTML } from "../utils/dom.js";

export function renderCourseDetail(root, courseId) {
  const course = getCourse(courseId);
  if (!course) {
    setHTML(
      root,
      html`
        <div class="page">
          ${backHeader("找不到課程", "/courses")}
          <div class="empty-state card">
            <div class="empty-state-content">
              <h2>這門課程不存在</h2>
              <p>它可能已被清除，或網址已經失效。</p>
              <a class="button primary" href="#/courses">返回課程列表</a>
            </div>
          </div>
        </div>
      `,
    );
    return;
  }

  const assignments = getState().assignments.filter((assignment) => assignment.courseId === course.id);
  const active = assignments.filter((assignment) => assignment.status !== "已完成").sort((a, b) => new Date(a.dueAt) - new Date(b.dueAt));
  const completed = assignments.filter((assignment) => assignment.status === "已完成");
  const nearest = active[0];

  setHTML(
    root,
    html`
      <div class="page course-detail-page">
        ${backHeader(
          course.name,
          "/courses",
          raw(html`
            <button class="icon-button primary" type="button" data-action="add-course-assignment" aria-label="新增作業">
              ${raw(icon("plus"))}
            </button>
          `),
        )}

        <section class="detail-hero card" style="${courseStyle(course)}">
          <div class="course-line">
            <span class="course-dot"></span>
            <span>課程</span>
          </div>
          <h1>${course.name}</h1>
          <p>${course.teacher}</p>
          <div class="detail-meta">
            <span class="tag">${active.length} 份未完成</span>
            <span class="tag">${completed.length} 份已完成</span>
          </div>
          <p>${nearest ? `最近截止：${nearest.title} · ${dueLabel(nearest.dueAt, nearest.status)}` : "目前沒有即將到期的作業"}</p>
        </section>

        <section class="page-section">
          <div class="section-heading"><h2>未完成作業</h2><span class="section-count">${active.length}</span></div>
          ${active.length
            ? raw(html`<div class="stack">${active.map((assignment) => assignmentCard(assignment, course))}</div>`)
            : raw(html`<div class="card note-card"><p>這門課目前沒有未完成作業。</p></div>`)}
        </section>

        <section class="page-section">
          <div class="section-heading"><h2>已完成作業</h2><span class="section-count">${completed.length}</span></div>
          ${completed.length
            ? raw(html`<div class="stack">${completed.map((assignment) => assignmentCard(assignment, course))}</div>`)
            : raw(html`<div class="card note-card"><p>完成的作業會整理在這裡。</p></div>`)}
        </section>
      </div>
    `,
  );
  bindCourseDetail(root, course);
}

function bindCourseDetail(root, course) {
  qs("[data-action='add-course-assignment']", root)?.addEventListener("click", () =>
    openAssignmentForm({
      preselectedCourseId: course.id,
      onSaved: (assignmentId) => navigate(`/assignments/${assignmentId}`),
    }),
  );
  root.querySelectorAll("[data-assignment-id]").forEach((card) => {
    const open = () => navigate(`/assignments/${card.dataset.assignmentId}`);
    card.addEventListener("click", open);
    card.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        open();
      }
    });
  });
}
