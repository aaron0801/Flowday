import { icon } from "../components/icons.js";
import { showToast } from "../components/feedback.js";
import {
  assignmentCard,
  backHeader,
  courseStyle,
  missingEntityPage,
} from "../components/ui.js";
import { guardEntity, runOperation, withPendingButton } from "../diagnostics/operations.js";
import { reportIssue } from "../diagnostics/diagnostics.js";
import { deleteCourse } from "../data/durable-actions.js";
import { coursePackingTemplateThingId } from "../courses/preclass-domain.js";
import { createPreclassService } from "../courses/preclass-service.js";
import {
  courseLinkKindLabel,
  courseResourceSummary,
} from "../courses/course-resources.js";
import { openAssignmentForm } from "../modals/assignment-form.js";
import { openCourseForm } from "../modals/course-form.js";
import { closeSheet, openConfirm, openSheet } from "../modals/sheet.js";
import { navigate } from "../router.js";
import { flowdayRuntime } from "../platform/runtime.js";
import { getCourse, getState, updateUi } from "../state.js";
import { dueLabel, formatLocalDate } from "../utils/date.js";
import { html, qs, raw, safeExternalUrl, setHTML } from "../utils/dom.js";

const carryReadFailures = new Set();

function readCourseCarry(course) {
  const repository = flowdayRuntime()?.repository;
  if (!repository?.ready) return { items: [] };
  try {
    carryReadFailures.delete(course.id);
    return createPreclassService(repository).thingCarry(coursePackingTemplateThingId(course.id));
  } catch (error) {
    if (!carryReadFailures.has(course.id)) {
      carryReadFailures.add(course.id);
      reportIssue({
        type: "preclass-card",
        title: "課程攜帶清單暫時無法顯示",
        location: `課程 → ${course.name} → 攜帶物品`,
        blockedAction: "查看固定攜帶物品",
        reason: "攜帶清單目前無法從本機資料庫安全讀取",
        recommendation: "課程與作業仍安全保留；請稍後重新進入此課程。",
        severity: "警告",
        courseId: course.id,
        error,
        technicalSummary: error?.message,
      });
    }
    return { items: [], unavailable: true };
  }
}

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
  const scheduleRules = (flowdayRuntime()?.repository?.list?.("course_schedule_rules") ?? [])
    .filter((rule) => rule.course_id === course.id);
  const exams = (flowdayRuntime()?.repository?.list?.("things") ?? [])
    .filter((thing) => thing.type === "exam" && thing.course_id === course.id)
    .sort((left, right) => (
      String(left.start_date ?? "9999-12-31").localeCompare(String(right.start_date ?? "9999-12-31"))
      || left.title.localeCompare(right.title, "zh-Hant")
    ));
  const carry = readCourseCarry(course);
  const resources = courseResourceSummary(course);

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
          <p>${course.teacher}${course.room ? `・${course.room}` : ""}</p>
          <button class="button secondary" type="button" data-action="course-menu">課程設定</button>
          <div class="detail-meta">
            <span class="tag">${active.length} 份未完成</span>
            <span class="tag">${completed.length} 份已完成</span>
          </div>
          <p>${nearest ? `最近截止：${nearest.title} · ${dueLabel(nearest.dueAt, nearest.status)}` : "目前沒有即將到期的作業"}</p>
        </section>

        <button class="completed-assignments-entry" type="button" data-action="manage-course-schedule">
          <span>課表與臨時異動</span>
          <span>${scheduleRules.length ? `${scheduleRules.length} 條規則` : "尚未設定"}&nbsp; ›</span>
        </button>

        <section class="page-section course-resource-section" aria-labelledby="course-resource-heading">
          <div class="section-heading">
            <div>
              <h2 id="course-resource-heading">常用連結</h2>
              <p class="section-supporting-copy">課程平台、共用雲端與線上會議集中在這裡。</p>
            </div>
            <button class="text-button" type="button" data-action="edit-course-resources">編輯</button>
          </div>
          ${resources.links.length
            ? raw(html`
                <div class="course-resource-list">
                  ${resources.links.map((link) => {
                    const href = safeExternalUrl(link.url);
                    if (!href) return "";
                    return raw(html`
                      <a class="course-resource-row" href="${href}" target="_blank" rel="noopener noreferrer">
                        <span>
                          <small>${courseLinkKindLabel(link.kind)}</small>
                          <strong>${link.label}</strong>
                        </span>
                        <span aria-hidden="true">↗</span>
                      </a>
                    `);
                  })}
                </div>
              `)
            : raw(html`<div class="card note-card"><p>尚未加入課程平台或常用連結。</p></div>`)}
          ${resources.notes ? raw(html`
            <details class="course-notes-disclosure">
              <summary>課程備註</summary>
              <p>${resources.notes}</p>
            </details>
          `) : ""}
        </section>

        <section class="page-section course-carry-section" aria-labelledby="course-carry-heading">
          <div class="section-heading">
            <div>
              <h2 id="course-carry-heading">固定攜帶物品</h2>
              <p class="section-supporting-copy">每堂課都會顯示；完成狀態只套用當次上課。</p>
            </div>
            <button class="text-button" type="button" data-action="add-course-carry">新增</button>
          </div>
          ${carry.unavailable
            ? raw(html`<div class="card note-card"><p>目前無法讀取攜帶清單，其他課程資料不受影響。</p></div>`)
            : carry.items.length
              ? raw(html`
                  <div class="course-carry-list">
                    ${carry.items.map((item) => raw(html`
                      <div class="course-carry-row">
                        <span>${item.content}</span>
                        <button
                          class="icon-button"
                          type="button"
                          data-course-carry-menu="${item.id}"
                          aria-label="管理攜帶物品：${item.content}"
                        >${raw(icon("more"))}</button>
                      </div>
                    `))}
                  </div>
                `)
              : raw(html`<div class="card note-card"><p>尚未設定固定攜帶物品。</p></div>`)}
        </section>

        <section class="page-section">
          <div class="section-heading"><h2>未完成作業</h2><span class="section-count">${active.length}</span></div>
          ${active.length
            ? raw(html`<div class="stack">${active.map((assignment) => assignmentCard(assignment, course))}</div>`)
            : raw(html`<div class="card note-card"><p>這門課目前沒有未完成作業。</p></div>`)}
        </section>

        <section class="page-section course-exam-section" aria-labelledby="course-exam-heading">
          <div class="section-heading">
            <h2 id="course-exam-heading">考試</h2>
            <span class="section-count">${exams.length}</span>
          </div>
          ${exams.length
            ? raw(html`
                <div class="course-exam-list">
                  ${exams.map((exam) => raw(html`
                    <a class="course-exam-row" href="#/exams/${exam.id}">
                      <span>
                        <strong>${exam.title}</strong>
                        <small>${exam.start_date ? formatLocalDate(exam.start_date, { weekday: "short" }) : "未設定日期"}</small>
                      </span>
                      <span class="tag">${exam.status === "completed" ? "已完成" : "待準備"}</span>
                    </a>
                  `))}
                </div>
              `)
            : raw(html`<div class="card note-card"><p>這門課目前沒有考試紀錄。</p></div>`)}
        </section>

        <button class="completed-assignments-entry" type="button" data-action="view-completed">
          <span>已完成作業</span>
          <span>${completed.length} 份&nbsp; ›</span>
        </button>
      </div>
    `,
  );
  bindCourseDetail(root, course, carry);
}

function bindCourseDetail(root, course, carry) {
  qs("[data-action='add-course-assignment']", root)?.addEventListener("click", () =>
    openCourseAssignmentMenu(course),
  );
  qs("[data-action='course-menu']", root)?.addEventListener("click", () => openCourseMenu(course.id, root));
  qs("[data-action='edit-course-resources']", root)?.addEventListener("click", () =>
    openCourseForm({
      courseId: course.id,
      onSaved: () => renderCourseDetail(root, course.id),
    }),
  );
  qs("[data-action='view-completed']", root)?.addEventListener("click", () =>
    navigate("/assignments/completed"),
  );
  qs("[data-action='manage-course-schedule']", root)?.addEventListener("click", () =>
    navigate(`/courses/${course.id}/schedule`),
  );
  qs("[data-action='add-course-carry']", root)?.addEventListener("click", () =>
    openCourseCarryForm({ course, root }),
  );
  root.querySelectorAll("[data-course-carry-menu]").forEach((button) => {
    button.addEventListener("click", () => {
      const item = carry.items.find((candidate) => candidate.id === button.dataset.courseCarryMenu);
      if (item) openCourseCarryMenu({ course, item, root });
    });
  });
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

function openCourseCarryForm({ course, root, item = null }) {
  const formId = `course-carry-form-${item?.id ?? "new"}`;
  const sheet = openSheet({
    title: item ? "編輯攜帶物品" : "新增攜帶物品",
    body: html`
      <form id="${formId}" class="form-grid" novalidate>
        <div class="field" data-field="content">
          <label for="course-carry-content">物品名稱</label>
          <input
            id="course-carry-content"
            name="content"
            value="${item?.content ?? ""}"
            maxlength="80"
            autocomplete="off"
            placeholder="例如：電腦、充電器或實體作品"
            autofocus
            required
          />
          <span class="field-error" data-error="content"></span>
        </div>
        <p class="form-help">這是每堂課的固定清單；首頁勾選只會完成當次上課。</p>
      </form>
    `,
    footer: html`
      <button class="button secondary" type="button" data-course-carry-cancel>取消</button>
      <button class="button primary" type="submit" form="${formId}">${item ? "儲存" : "新增"}</button>
    `,
  });
  const form = qs(`#${formId}`, sheet);
  const input = qs("[name='content']", form);
  const error = qs("[data-error='content']", form);
  const submit = qs(`[form='${formId}']`, sheet.parentElement);
  qs("[data-course-carry-cancel]", sheet.parentElement).addEventListener("click", () => closeSheet());
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const content = input.value.trim().replace(/\s+/g, " ");
    if (!content) {
      error.textContent = "請輸入要攜帶的物品";
      input.focus();
      return;
    }
    error.textContent = "";
    const service = createPreclassService(flowdayRuntime().repository);
    const result = await withPendingButton(submit, "儲存中…", () => runOperation({
      key: `course:carry:${course.id}:${item?.id ?? "new"}`,
      label: item ? "儲存攜帶物品" : "新增攜帶物品",
      location: `課程 → ${course.name} → 固定攜帶物品`,
      blockedAction: item ? "儲存攜帶物品修改" : "新增攜帶物品",
      reason: "攜帶物品目前無法安全寫入本機資料庫",
      recommendation: "輸入內容仍保留在表單中；請稍後再試。",
      courseId: course.id,
      execute: () => service.saveCourseCarryItem({
        courseId: course.id,
        id: item?.id,
        content,
        sort_order: item?.sortOrder,
      }),
    }));
    if (!result.ok || result.value?.ok === false) {
      showToast("攜帶物品尚未儲存，輸入內容已保留");
      return;
    }
    closeSheet(() => {
      showToast(item ? "攜帶物品已更新" : "攜帶物品已新增");
      renderCourseDetail(root, course.id);
    });
  });
}

function openCourseCarryMenu({ course, item, root }) {
  const sheet = openSheet({
    title: item.content,
    body: html`
      <div class="option-list">
        <button class="option-row" type="button" data-course-carry-action="edit">編輯</button>
        <button class="option-row danger-text" type="button" data-course-carry-action="remove">移除固定項目</button>
      </div>
    `,
  });
  qs("[data-course-carry-action='edit']", sheet).addEventListener("click", () => {
    closeSheet(() => openCourseCarryForm({ course, item, root }));
  });
  qs("[data-course-carry-action='remove']", sheet).addEventListener("click", () => {
    closeSheet(() => openConfirm({
      title: `移除「${item.content}」？`,
      message: "只會移除課程固定清單；已產生的單次課程紀錄不會被靜默刪除。",
      confirmLabel: "移除",
      danger: true,
      onConfirm: async () => {
        const service = createPreclassService(flowdayRuntime().repository);
        const result = await runOperation({
          key: `course:carry:remove:${item.id}`,
          label: "移除攜帶物品",
          location: `課程 → ${course.name} → 固定攜帶物品`,
          blockedAction: `移除「${item.content}」`,
          reason: "攜帶物品目前無法安全移到垃圾桶",
          recommendation: "原本項目仍保留；請稍後再試。",
          courseId: course.id,
          execute: () => service.removeCarryItem(item.id),
        });
        if (!result.ok || result.value?.ok === false) return;
        showToast("已移除固定攜帶物品");
        renderCourseDetail(root, course.id);
      },
    }));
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
    const repository = flowdayRuntime().repository;
    const relatedContentCount = new Set([
      ...repository.list("things").filter((thing) => thing.course_id === courseId).map((thing) => thing.id),
      ...repository.list("assignments").filter((assignment) => assignment.course_id === courseId).map((assignment) => assignment.id),
    ]).size;
    if (relatedContentCount) {
      closeSheet(() => {
        openConfirm({
          title: `刪除「${course.name}」？`,
          message: `這門課仍有 ${relatedContentCount} 筆相關內容${assignmentCount ? `，包含 ${assignmentCount} 份作業` : ""}。可保留作業與考試，解除課程關聯後將課程與課表移到垃圾桶。`,
          confirmLabel: "保留內容並刪除課程",
          cancelLabel: "取消刪除",
          danger: true,
          onConfirm: async () => {
            const operation = await runOperation({
              key: `course:unlink-delete:${courseId}`,
              label: "解除關聯並刪除課程",
              location: `課程 → ${course.name}`,
              blockedAction: "保留相關內容並將課程移到垃圾桶",
              reason: "課程與相關內容目前無法在同一個安全交易中更新",
              recommendation: "課程、作業與考試仍維持原狀；請稍後再試。",
              execute: () => deleteCourse(courseId, { preserveRelated: true }),
            });
            if (!operation.ok || !operation.value?.ok) return;
            showToast(`課程已刪除，${operation.value.unlinkedCount} 筆內容已保留`);
            navigate("/courses", { replace: true });
          },
        });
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
