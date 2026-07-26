import { icon } from "../components/icons.js";
import {
  assignmentCard,
  backHeader,
  courseStyle,
  missingEntityPage,
} from "../components/ui.js";
import { guardEntity, runOperation } from "../diagnostics/operations.js";
import { deleteCourse } from "../data/durable-actions.js";
import { openAssignmentForm } from "../modals/assignment-form.js";
import { openCourseForm } from "../modals/course-form.js";
import { closeSheet, openConfirm, openSheet } from "../modals/sheet.js";
import { navigate } from "../router.js";
import { getCourse, getState, updateUi } from "../state.js";
import { dueLabel } from "../utils/date.js";
import { html, qs, raw, setHTML } from "../utils/dom.js";

export function renderCourseDetail(root, courseId) {
  const course = getCourse(courseId);
  if (!guardEntity(course, {
    entityType: "課程",
    location: "課程詳情",
    blockedAction: "查看課程內容",
    fallback: "返回課程列表重新選擇；這可能是已刪除課程的舊連結。",
  })) {
    setHTML(root, missingEntityPage({
      title: "找不到課程",
      heading: "這門課程不存在",
      description: "它可能已被刪除，或目前網址已經失效。原有其他課程不受影響。",
      fallback: "/courses",
      actionLabel: "返回課程列表",
    }));
    return;
  }

  const assignments = getState().assignments.filter((assignment) => assignment.courseId === course.id);
  const active = assignments
    .filter((assignment) => assignment.status !== "已完成")
    .sort((a, b) => a.dueAt.localeCompare(b.dueAt));
  const completed = assignments.filter((assignment) => assignment.status === "已完成");
  const nearest = active[0];

  setHTML(
    root,
    html`
      <div class="page course-detail-page">
        ${backHeader(
          "課程詳情",
          "/courses",
          raw(html`
            <button class="icon-button primary" type="button" data-action="add-course-assignment" aria-label="新增到 ${course.name}">
              ${raw(icon("plus"))}
            </button>
          `),
        )}

        <section class="detail-hero card" style="${courseStyle(course)}">
          <div class="course-line">
            <span class="course-dot"></span>
            <span>課程</span>
          </div>
          <h2>${course.name}</h2>
          <p>${course.teacher}</p>
          <button class="button secondary" type="button" data-action="course-menu">課程設定</button>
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

        <button class="completed-assignments-entry" type="button" data-action="view-completed">
          <span>已完成作業</span>
          <span>${completed.length} 份&nbsp; ›</span>
        </button>
      </div>
    `,
  );
  bindCourseDetail(root, course);
}

function bindCourseDetail(root, course) {
  qs("[data-action='add-course-assignment']", root)?.addEventListener("click", () =>
    openCourseAssignmentMenu(course),
  );
  qs("[data-action='course-menu']", root)?.addEventListener("click", () => openCourseMenu(course.id, root));
  qs("[data-action='view-completed']", root)?.addEventListener("click", () =>
    navigate("/assignments/completed"),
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

function openCourseAssignmentMenu(course) {
  const sheet = openSheet({
    title: `新增到「${course.name}」`,
    body: html`
      <div class="add-menu-list">
        <button class="add-menu-row" type="button" data-course-add="paste">
          <strong>快速貼上作業</strong>
          <span>保留目前課程並檢查辨識衝突</span>
        </button>
        <button class="add-menu-row" type="button" data-course-add="manual">
          <strong>手動新增作業</strong>
          <span>預先選取目前課程</span>
        </button>
      </div>
    `,
  });
  qs("[data-course-add='paste']", sheet).addEventListener("click", () => {
    closeSheet(() => {
      updateUi("quickPaste", {
        sourceText: "",
        parsed: null,
        stage: "input",
        returnTo: `/courses/${course.id}`,
        preselectedCourseId: course.id,
      });
      navigate("/quick-paste");
    });
  });
  qs("[data-course-add='manual']", sheet).addEventListener("click", () => {
    closeSheet(() =>
      openAssignmentForm({
        preselectedCourseId: course.id,
        onSaved: (assignmentId) => navigate(`/assignments/${assignmentId}`),
      }),
    );
  });
}

function openCourseMenu(courseId, root) {
  const course = getCourse(courseId);
  if (!course) return;
  const sheet = openSheet({
    title: "課程操作",
    body: html`
      <div class="option-list">
        <button class="option-row" type="button" data-course-action="edit">編輯課程</button>
        <button class="option-row danger-text" type="button" data-course-action="delete">刪除課程</button>
      </div>
    `,
  });
  qs("[data-course-action='edit']", sheet).addEventListener("click", () => {
    closeSheet(() =>
      openCourseForm({
        courseId,
        onSaved: () => renderCourseDetail(root, courseId),
      }),
    );
  });
  qs("[data-course-action='delete']", sheet).addEventListener("click", () => {
    const assignmentCount = getState().assignments.filter((assignment) => assignment.courseId === courseId).length;
    if (assignmentCount) {
      closeSheet(() => {
        const info = openSheet({
          title: "無法刪除課程",
          body: html`<p>這門課仍有 ${assignmentCount} 份作業，請先移動或刪除作業。</p>`,
          footer: html`<button class="button primary full" type="button" data-course-info-close>知道了</button>`,
        });
        qs("[data-course-info-close]", info.parentElement).addEventListener("click", () => closeSheet());
      });
      return;
    }
    closeSheet(() => {
      openConfirm({
        title: `刪除「${course.name}」？`,
        message: "這門課程目前沒有作業，可以安全刪除。",
        confirmLabel: "刪除課程",
        danger: true,
        onConfirm: async () => {
          const operation = await runOperation({
            key: `course:delete:${courseId}`,
            label: "刪除課程",
            location: `課程 → ${course.name}`,
            blockedAction: "將課程移到垃圾桶",
            recommendation: "課程仍安全保留；請稍後再試。",
            execute: () => deleteCourse(courseId),
          });
          if (operation.ok && operation.value?.ok) navigate("/courses", { replace: true });
        },
      });
    });
  });
}
