import { showToast } from "../components/feedback.js";
import { bindDateSettingRows, courseStyle, missingEntityPage } from "../components/ui.js";
import { runOperation, withPendingButton } from "../diagnostics/operations.js";
import { executeTransactionPlan } from "../data/transaction-plans.js";
import {
  buildEventEditorPlan,
  eventEditorValues,
} from "../agenda/event-editor-plan.js";
import { openCoursePicker } from "../modals/course-picker.js";
import { openConfirm } from "../modals/sheet.js";
import { flowdayRuntime } from "../platform/runtime.js";
import { back, navigate, setNavigationGuard } from "../router.js";
import { html, qs, raw, setHTML } from "../utils/dom.js";

function beforeUnload(event) {
  event.preventDefault();
  event.returnValue = true;
}

function setBeforeUnload(enabled) {
  if (enabled) window.addEventListener("beforeunload", beforeUnload);
  else window.removeEventListener("beforeunload", beforeUnload);
}

function typeControl(values, lockType) {
  const types = [
    ["personal-event", "行程"],
    ["reminder", "提醒"],
    ["project-stage", "專案階段"],
  ];
  return raw(html`
    <div class="segmented" role="radiogroup" aria-label="安排類型">
      ${types.map(([value, label]) => raw(html`
        <label>
          <input
            type="radio"
            name="type"
            value="${value}"
            ${values.type === value ? raw("checked") : ""}
            ${lockType && values.type !== value ? raw("disabled") : ""}
          />${label}
        </label>
      `))}
    </div>
  `);
}

export function calendarItemEditorMarkup({ values, course, editing }) {
  const projectStage = values.type === "project-stage";
  return html`
    <div class="page editor-page calendar-item-editor-page">
      <header class="editor-header">
        <button class="text-button" type="button" data-calendar-editor-cancel>取消</button>
        <h1>${editing ? "編輯安排" : "新增安排"}</h1>
        <button class="text-button" type="submit" form="calendar-item-editor-form" data-calendar-editor-save>儲存</button>
      </header>
      <form id="calendar-item-editor-form" class="editor-form" novalidate>
        <p class="form-error-summary" data-calendar-editor-error tabindex="-1" role="alert" hidden></p>
        <section class="editor-section is-static">
          <div class="editor-section-body form-grid">
            <div class="field">
              <span class="field-label">類型</span>
              ${typeControl(values, projectStage)}
            </div>
            <div class="field">
              <label for="calendar-item-title">名稱</label>
              <input id="calendar-item-title" name="title" value="${values.title}" maxlength="500" required autocomplete="off" />
            </div>
            <div class="field">
              <span class="field-label">課程</span>
              <button class="picker-button" type="button" data-calendar-course-picker style="${courseStyle(course)}">
                <span class="course-dot" aria-hidden="true"></span>
                <span data-calendar-course-label>${course?.name ?? "未連結課程"}</span>
                <span aria-hidden="true">›</span>
              </button>
              <button class="text-button calendar-course-clear" type="button" data-calendar-course-clear ${course ? "" : raw("hidden")}>移除課程關聯</button>
            </div>
            <label class="settings-row calendar-all-day-row">
              <span><strong>全天</strong><small>關閉後可設定開始與結束時間</small></span>
              <span class="switch"><input type="checkbox" name="allDay" ${values.allDay ? raw("checked") : ""} /><span class="switch-track"></span></span>
            </label>
            <div class="date-settings card">
              <label class="date-setting-row field" for="calendar-item-date">
                <span>日期</span>
                <input id="calendar-item-date" name="date" type="date" value="${values.date}" required aria-label="日期" />
                <span class="date-setting-value" data-date-setting-value aria-hidden="true"></span>
                <span class="date-setting-chevron" aria-hidden="true">›</span>
              </label>
              <label class="date-setting-row field" for="calendar-item-start-time" data-calendar-time-row>
                <span data-calendar-start-label>開始時間</span>
                <input id="calendar-item-start-time" name="startTime" type="time" value="${values.startTime}" aria-label="開始時間" />
                <span class="date-setting-value" data-date-setting-value aria-hidden="true"></span>
                <span class="date-setting-chevron" aria-hidden="true">›</span>
              </label>
              <label class="date-setting-row field" for="calendar-item-end-date" data-calendar-end-row>
                <span>結束日期</span>
                <input id="calendar-item-end-date" name="endDate" type="date" value="${values.endDate}" aria-label="結束日期" />
                <span class="date-setting-value" data-date-setting-value aria-hidden="true"></span>
                <span class="date-setting-chevron" aria-hidden="true">›</span>
              </label>
              <label class="date-setting-row field" for="calendar-item-end-time" data-calendar-end-row data-calendar-time-row>
                <span>結束時間</span>
                <input id="calendar-item-end-time" name="endTime" type="time" value="${values.endTime}" aria-label="結束時間" />
                <span class="date-setting-value" data-date-setting-value aria-hidden="true"></span>
                <span class="date-setting-chevron" aria-hidden="true">›</span>
              </label>
            </div>
            <div class="field">
              <label for="calendar-item-location">地點</label>
              <input id="calendar-item-location" name="location" value="${values.location}" maxlength="500" autocomplete="off" />
            </div>
            <div class="field">
              <span class="field-label">優先程度</span>
              <div class="segmented" role="radiogroup" aria-label="優先程度">
                ${[["low", "低"], ["normal", "一般"], ["high", "高"]].map(([value, label]) => raw(html`
                  <label><input type="radio" name="priority" value="${value}" ${values.priority === value ? raw("checked") : ""} />${label}</label>
                `))}
              </div>
            </div>
            <div class="field">
              <label for="calendar-item-notes">備註</label>
              <textarea id="calendar-item-notes" name="notes" class="textarea-large" maxlength="20000">${values.notes}</textarea>
            </div>
          </div>
        </section>
        ${editing && !projectStage ? raw(html`
          <section class="danger-zone" aria-labelledby="calendar-danger-title">
            <h2 id="calendar-danger-title">危險操作</h2>
            <p>刪除後會移到垃圾桶，可在設定中復原。</p>
            <button class="button ghost danger-text" type="button" data-calendar-item-delete>刪除這項安排</button>
          </section>
        `) : ""}
      </form>
    </div>
  `;
}

export function renderCalendarItemEditor(root, {
  itemId = null,
  fallbackDate = "",
} = {}) {
  const runtime = flowdayRuntime();
  const snapshot = runtime?.repository?.snapshot?.() ?? {};
  const existing = itemId ? runtime?.repository?.get("things", itemId) : null;
  if (itemId && (!existing || !["personal-event", "reminder", "project-stage"].includes(existing.type))) {
    setHTML(root, missingEntityPage({
      title: "編輯安排",
      heading: "找不到這項安排",
      description: "它可能已移到垃圾桶，或目前裝置尚未完成同步。",
      fallback: "/calendar",
      actionLabel: "返回行事曆",
    }));
    return;
  }
  const values = eventEditorValues(existing, fallbackDate);
  const courses = new Map((snapshot.courses ?? []).map((course) => [course.id, course]));
  let selectedCourseId = values.courseId;
  let dirty = false;
  let submitting = false;
  setHTML(root, calendarItemEditorMarkup({
    values,
    course: courses.get(selectedCourseId),
    editing: Boolean(existing),
  }));
  const form = qs("#calendar-item-editor-form", root);
  bindDateSettingRows(form);
  const cleanup = () => {
    setNavigationGuard(null);
    setBeforeUnload(false);
  };
  const markDirty = () => {
    if (dirty) return;
    dirty = true;
    setBeforeUnload(true);
  };
  const requestLeave = (proceed) => {
    if (!dirty || submitting) {
      cleanup();
      proceed();
      return;
    }
    openConfirm({
      title: "放棄尚未儲存的安排？",
      message: "目前輸入的內容不會寫入行事曆。",
      confirmLabel: "放棄並離開",
      cancelLabel: "繼續編輯",
      danger: true,
      onConfirm: () => {
        dirty = false;
        cleanup();
        proceed();
      },
    });
  };
  setNavigationGuard(requestLeave);

  const syncFields = () => {
    const type = qs('[name="type"]:checked', form)?.value ?? values.type;
    const allDay = qs('[name="allDay"]', form).checked;
    form.querySelectorAll("[data-calendar-end-row]").forEach((row) => {
      row.hidden = type === "reminder";
      row.querySelector("input").disabled = type === "reminder";
    });
    form.querySelectorAll("[data-calendar-time-row]").forEach((row) => {
      const hidden = allDay || (type === "reminder" && row.hasAttribute("data-calendar-end-row"));
      row.hidden = hidden;
      row.querySelector("input").disabled = hidden;
    });
    qs("[data-calendar-start-label]", form).textContent = type === "reminder" ? "提醒時間" : "開始時間";
  };
  syncFields();
  form.addEventListener("input", () => {
    markDirty();
    const output = qs("[data-calendar-editor-error]", form);
    output.hidden = true;
    output.textContent = "";
  });
  form.addEventListener("change", (event) => {
    markDirty();
    if (["type", "allDay"].includes(event.target.name)) syncFields();
  });
  qs("[data-calendar-editor-cancel]", root).addEventListener("click", () => back("/calendar"));
  qs("[data-calendar-course-picker]", form).addEventListener("click", () => {
    openCoursePicker({
      selectedId: selectedCourseId,
      onSelect: (course) => {
        if (!course) return;
        selectedCourseId = course.id;
        qs("[data-calendar-course-label]", form).textContent = course.name;
        qs("[data-calendar-course-picker]", form).style.setProperty("--course-color", `var(--course-${course.color})`);
        qs("[data-calendar-course-clear]", form).hidden = false;
        markDirty();
      },
    });
  });
  qs("[data-calendar-course-clear]", form).addEventListener("click", () => {
    selectedCourseId = "";
    qs("[data-calendar-course-label]", form).textContent = "未連結課程";
    qs("[data-calendar-course-picker]", form).style.setProperty("--course-color", "var(--course-gray)");
    qs("[data-calendar-course-clear]", form).hidden = true;
    markDirty();
  });

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (submitting) return;
    withPendingButton(qs("[data-calendar-editor-save]", root), "儲存中…", async () => {
      submitting = true;
      const data = new FormData(form);
      let plan;
      try {
        plan = buildEventEditorPlan({
          existing,
          accountId: runtime?.accountId,
          values: {
            title: data.get("title"),
            type: data.get("type"),
            date: data.get("date"),
            startTime: data.get("startTime"),
            endDate: data.get("endDate"),
            endTime: data.get("endTime"),
            allDay: data.get("allDay") === "on",
            courseId: selectedCourseId,
            location: data.get("location"),
            notes: data.get("notes"),
            priority: data.get("priority"),
          },
        });
      } catch (error) {
        submitting = false;
        const output = qs("[data-calendar-editor-error]", form);
        output.textContent = error?.message || "請檢查行程資料後再試一次";
        output.hidden = false;
        output.focus();
        return;
      }
      const operation = await runOperation({
        key: `calendar:item:${plan.targetThingId}`,
        label: existing ? "儲存安排" : "新增安排",
        location: existing ? `行事曆 → ${existing.title} → 編輯` : "行事曆 → 新增安排",
        blockedAction: existing ? "儲存安排修改" : "新增安排",
        reason: "安排目前無法寫入這台裝置",
        recommendation: "輸入內容仍保留；請稍後再試一次。",
        execute: () => executeTransactionPlan(runtime.repository, plan),
      });
      if (!operation.ok) {
        submitting = false;
        return;
      }
      dirty = false;
      cleanup();
      showToast(existing ? "安排已更新" : "安排已加入行事曆");
      navigate("/calendar", { replace: true, bypassGuard: true });
    });
  });

  qs("[data-calendar-item-delete]", form)?.addEventListener("click", () => {
    openConfirm({
      title: `刪除「${existing.title}」？`,
      message: "這項安排會移到垃圾桶，可在設定中復原。",
      confirmLabel: "移到垃圾桶",
      cancelLabel: "取消",
      danger: true,
      onConfirm: async () => {
        const operation = await runOperation({
          key: `calendar:delete:${existing.id}`,
          label: "刪除安排",
          location: `行事曆 → ${existing.title}`,
          blockedAction: "將安排移到垃圾桶",
          reason: "目前無法更新這台裝置的資料",
          recommendation: "安排仍安全保留；請稍後再試一次。",
          execute: () => runtime.repository.remove("things", existing.id),
        });
        if (!operation.ok) return;
        dirty = false;
        cleanup();
        showToast("安排已移到垃圾桶");
        navigate("/calendar", { replace: true, bypassGuard: true });
      },
    });
  });
  if (!existing) requestAnimationFrame(() => qs("[name='title']", form)?.focus());
}
