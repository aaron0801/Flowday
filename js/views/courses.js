import { icon } from "../components/icons.js";
import { courseStyle, emptyState, pageHeader } from "../components/ui.js";
import { openAddMenu } from "../modals/add-menu.js";
import { openCourseForm } from "../modals/course-form.js";
import { navigate } from "../router.js";
import { getState } from "../state.js";
import { dueLabel } from "../utils/date.js";
import { html, qs, raw, setHTML } from "../utils/dom.js";

export function renderCourses(root) {
  const { courses, assignments } = getState();
  setHTML(
    root,
    html`
      <div class="page courses-page">
        ${pageHeader({
          title: "課程",
          action: raw(html`
            <button class="icon-button primary" type="button" data-action="add-menu" aria-label="新增內容">
              ${raw(icon("plus"))}
            </button>
          `),
        })}

        ${courses.length
          ? raw(html`
              <div class="course-grid stack">
                ${courses.map((course) => {
                  const courseAssignments = assignments.filter((assignment) => assignment.courseId === course.id);
                  const active = courseAssignments.filter((assignment) => assignment.status !== "已完成");
                  const nearest = [...active].sort((a, b) => a.dueAt.localeCompare(b.dueAt))[0];
                  return raw(html`
                    <article
                      class="course-card"
                      style="${courseStyle(course)}"
                      tabindex="0"
                      role="link"
                      data-course-id="${course.id}"
                      aria-label="查看 ${course.name}"
                    >
                      <span class="course-accent"></span>
                      <div class="course-card-body">
                        <div class="course-card-head">
                          <div>
                            <h3>${course.name}</h3>
                            <p>${course.teacher}</p>
                          </div>
                          <span class="tag">${active.length} 份進行中</span>
                        </div>
                        <div class="course-card-meta">
                          <span>${nearest ? `最近：${nearest.title}` : "目前沒有未完成作業"}</span>
                          <span>${nearest ? dueLabel(nearest.dueAt, nearest.status) : ""}</span>
                        </div>
                      </div>
                    </article>
                  `);
                })}
              </div>
            `)
          : emptyState({
              title: "建立你的第一門課程",
              description: "課程可以幫助你整理作業、截止日期與進度。",
              actionLabel: "新增課程",
              action: "add-course",
              iconName: "courses",
            })}
      </div>
    `,
  );
  bindCourses(root);
}

function bindCourses(root) {
  qs("[data-action='add-menu']", root)?.addEventListener("click", () =>
    openAddMenu({ onCourseSaved: () => renderCourses(root) }),
  );
  qs("[data-action='add-course']", root)?.addEventListener("click", () =>
    openCourseForm({ onSaved: () => renderCourses(root) }),
  );
  root.querySelectorAll("[data-course-id]").forEach((card) => {
    const open = () => navigate(`/courses/${card.dataset.courseId}`);
    card.addEventListener("click", open);
    card.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        open();
      }
    });
  });
}
