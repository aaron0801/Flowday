import { showToast } from "../components/feedback.js";
import { bindDateSettingRows, courseStyle, missingEntityPage } from "../components/ui.js";
import { runOperation, withPendingButton } from "../diagnostics/operations.js";
import { executeTransactionPlan } from "../data/transaction-plans.js";
import { buildExamEditorPlan, examEditorValues } from "../exams/editor-plan.js";
import { selectExamRecord } from "../exams/selectors.js";
import { openCoursePicker } from "../modals/course-picker.js";
import { openConfirm } from "../modals/sheet.js";
import { flowdayRuntime } from "../platform/runtime.js";
import { back, navigate, setNavigationGuard } from "../router.js";
import { html, qs, qsa, raw, setHTML, uid } from "../utils/dom.js";

function beforeUnload(event) {
  event.preventDefault();
  event.returnValue = true;
}

function setBeforeUnload(enabled) {
  if (enabled) window.addEventListener("beforeunload", beforeUnload);
  else window.removeEventListener("beforeunload", beforeUnload);
}

function listRow(item, label) {
  return raw(html`
    <div class="list-editor-row" data-exam-list-row data-item-id="${item.id ?? ""}">
      <input
        type="text"
        value="${item.content ?? item.title ?? item ?? ""}"
        maxlength="500"
        aria-label="${label}內容"
        data-exam-list-input
      />
      <button class="list-delete-button" type="button" data-exam-list-delete aria-label="刪除${label}">刪除</button>
    </div>
  `);
}

function listEditor(name, label, items, addLabel) {
  return raw(html`
    <div class="list-editor" data-exam-list="${name}" data-item-label="${label}">
      <div class="list-editor-items" data-exam-list-items>
        ${items.map((item) => listRow(item, label))}
      </div>
      <button class="button ghost list-add-button" type="button" data-exam-list-add>＋ ${addLabel}</button>
    </div>
  `);
}

function collectList(form, name, original = []) {
  const previous = new Map(original.map((item) => [item.id, item]));
  return qsa(`[data-exam-list="${name}"] [data-exam-list-row]`, form)
    .map((row) => {
      const content = qs("[data-exam-list-input]", row)?.value.trim();
      if (!content) return null;
      return {
        ...previous.get(row.dataset.itemId),
        id: row.dataset.itemId || undefined,
        content,
      };
    })
    .filter(Boolean);
}

function collectValues(form, selectedCourseId, initial) {
  const data = new FormData(form);
  const openBookValue = String(data.get("openBook") ?? "");
  return {
    title: data.get("title"),
    courseId: selectedCourseId || null,
    date: data.get("date"),
    time: data.get("time"),
    priority: data.get("priority"),
    notes: data.get("notes"),
    scope: data.get("scope"),
    questionTypes: data.get("questionTypes"),
    room: data.get("room"),
    seat: data.get("seat"),
    openBook: openBookValue === "true" ? true : openBookValue === "false" ? false : null,
    grade: data.get("grade"),
    makeupInformation: data.get("makeupInformation"),
    reviewTopics: collectList(form, "reviewTopics", initial.reviewTopics),
    packingItems: collectList(form, "packingItems", initial.packingItems),
  };
}

function setFieldError(form, message) {
  const output = qs("[data-exam-form-error]", form);
  output.textContent = message;
  output.hidden = !message;
  if (message) output.focus();
}

export function examEditorMarkup({ values, course, editing }) {
  return html`
    <div class="page editor-page exam-editor-page">
      <header class="editor-header">
        <button class="text-button" type="button" data-exam-editor-cancel>取消</button>
        <h1>${editing ? "編輯考試" : "新增考試"}</h1>
        <button class="text-button" type="submit" form="exam-editor-form" data-exam-editor-save>儲存</button>
      </header>
      <form id="exam-editor-form" class="editor-form" novalidate>
        <p class="form-error-summary" data-exam-form-error tabindex="-1" role="alert" hidden></p>
        <details class="editor-section" open>
          <summary><span>基本資料</span><span class="editor-section-chevron" aria-hidden="true">›</span></summary>
          <div class="editor-section-body form-grid">
            <div class="field">
              <label for="exam-editor-title">考試名稱</label>
              <input id="exam-editor-title" name="title" value="${values.title}" maxlength="500" required autocomplete="off" />
            </div>
            <div class="field">
              <span class="field-label">課程</span>
              <button class="picker-button" type="button" data-exam-course-picker style="${courseStyle(course)}">
                <span class="course-dot" aria-hidden="true"></span>
                <span data-exam-course-label>${course?.name ?? "未分類課程"}</span>
                <span aria-hidden="true">›</span>
              </button>
            </div>
            <div class="date-settings card">
              <label class="date-setting-row field" for="exam-editor-date">
                <span>考試日期</span>
                <input id="exam-editor-date" name="date" type="date" value="${values.date}" required aria-label="考試日期" />
                <span class="date-setting-value" data-date-setting-value aria-hidden="true"></span>
                <span class="date-setting-chevron" aria-hidden="true">›</span>
              </label>
              <label class="date-setting-row field" for="exam-editor-time">
                <span>開始時間</span>
                <input id="exam-editor-time" name="time" type="time" value="${values.time}" aria-label="開始時間，可不設定" />
                <span class="date-setting-value" data-date-setting-value aria-hidden="true"></span>
                <span class="date-setting-chevron" aria-hidden="true">›</span>
              </label>
            </div>
            <div class="field">
              <span class="field-label">優先程度</span>
              <div class="segmented" role="radiogroup" aria-label="考試優先程度">
                ${[["normal", "一般"], ["high", "重要"], ["critical", "非常重要"]].map(([value, label]) => raw(html`
                  <label><input type="radio" name="priority" value="${value}" ${values.priority === value ? raw("checked") : ""} />${label}</label>
                `))}
              </div>
            </div>
            <div class="field">
              <label for="exam-editor-room">教室</label>
              <input id="exam-editor-room" name="room" value="${values.room}" maxlength="500" autocomplete="off" />
            </div>
            <div class="field">
              <label for="exam-editor-seat">座位</label>
              <input id="exam-editor-seat" name="seat" value="${values.seat}" maxlength="200" autocomplete="off" />
            </div>
          </div>
        </details>

        <details class="editor-section" open>
          <summary><span>考試內容</span><span class="editor-section-chevron" aria-hidden="true">›</span></summary>
          <div class="editor-section-body form-grid">
            <div class="field">
              <label for="exam-editor-scope">考試範圍</label>
              <textarea id="exam-editor-scope" name="scope" class="textarea-large" maxlength="10000">${values.scope}</textarea>
            </div>
            <div class="field">
              <label for="exam-editor-question-types">題型</label>
              <input id="exam-editor-question-types" name="questionTypes" value="${values.questionTypes.join("、")}" maxlength="1000" placeholder="例如：選擇題、申論題" />
            </div>
            <div class="field">
              <span class="field-label">開書方式</span>
              <div class="segmented" role="radiogroup" aria-label="開書方式">
                ${[["", "未設定"], ["true", "開書"], ["false", "閉書"]].map(([value, label]) => raw(html`
                  <label><input type="radio" name="openBook" value="${value}" ${String(values.openBook ?? "") === value ? raw("checked") : ""} />${label}</label>
                `))}
              </div>
            </div>
            <div class="field">
              <label for="exam-editor-notes">備註</label>
              <textarea id="exam-editor-notes" name="notes" class="textarea-large" maxlength="20000">${values.notes}</textarea>
            </div>
          </div>
        </details>

        <details class="editor-section" open>
          <summary>
            <span>複習主題</span>
            <span class="editor-section-count">${values.reviewTopics.length} 項</span>
            <span class="editor-section-chevron" aria-hidden="true">›</span>
          </summary>
          <div class="editor-section-body">
            ${listEditor("reviewTopics", "複習主題", values.reviewTopics, "新增複習主題")}
          </div>
        </details>

        <details class="editor-section">
          <summary>
            <span>攜帶物品</span>
            <span class="editor-section-count">${values.packingItems.length} 項</span>
            <span class="editor-section-chevron" aria-hidden="true">›</span>
          </summary>
          <div class="editor-section-body">
            ${listEditor("packingItems", "攜帶物品", values.packingItems, "新增攜帶物品")}
          </div>
        </details>

        <details class="editor-section">
          <summary><span>結果與補考</span><span class="editor-section-chevron" aria-hidden="true">›</span></summary>
          <div class="editor-section-body form-grid">
            <div class="field"><label for="exam-editor-grade">成績</label><input id="exam-editor-grade" name="grade" value="${values.grade}" maxlength="200" /></div>
            <div class="field"><label for="exam-editor-makeup">補考資訊</label><textarea id="exam-editor-makeup" name="makeupInformation" class="textarea-large" maxlength="5000">${values.makeupInformation}</textarea></div>
          </div>
        </details>
      </form>
    </div>
  `;
}

export function renderExamEditor(root, examId = null) {
  const runtime = flowdayRuntime();
  const snapshot = runtime?.repository?.snapshot?.() ?? {};
  const editing = Boolean(examId);
  const record = editing
    ? selectExamRecord({
        things: snapshot.things,
        examDetails: snapshot.exam_details,
        itemBlocks: snapshot.item_blocks,
        courses: snapshot.courses,
      }, examId)
    : null;
  if (editing && !record) {
    setHTML(root, missingEntityPage({
      title: "編輯考試",
      heading: "找不到這場考試",
      description: "考試可能已刪除，或目前裝置尚未完成同步。",
      fallback: "/exams",
      actionLabel: "返回考試",
    }));
    return;
  }
  const values = examEditorValues(record);
  let selectedCourseId = values.courseId;
  const courses = new Map((snapshot.courses ?? []).map((course) => [course.id, course]));
  let dirty = false;
  let submitting = false;
  const fallback = editing ? `/exams/${examId}` : "/exams";
  setHTML(root, examEditorMarkup({
    values,
    course: courses.get(selectedCourseId),
    editing,
  }));
  const form = qs("#exam-editor-form", root);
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
      title: "放棄尚未儲存的考試內容？",
      message: "目前輸入的考試資料仍保留在這個畫面。",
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
  form.addEventListener("input", () => {
    markDirty();
    setFieldError(form, "");
  });
  form.addEventListener("change", markDirty);
  qs("[data-exam-editor-cancel]", root).addEventListener("click", () => back(fallback));
  qs("[data-exam-course-picker]", root).addEventListener("click", () => {
    openCoursePicker({
      selectedId: selectedCourseId,
      onSelect: (course) => {
        if (!course) return;
        selectedCourseId = course.id;
        qs("[data-exam-course-label]", root).textContent = course.name;
        qs("[data-exam-course-picker]", root).style.setProperty(
          "--course-color",
          `var(--course-${course.color})`,
        );
        markDirty();
      },
    });
  });
  qsa("[data-exam-list]", form).forEach((editor) => {
    qs("[data-exam-list-add]", editor).addEventListener("click", () => {
      const holder = document.createElement("div");
      setHTML(holder, html`${listRow({ id: uid("draft"), content: "" }, editor.dataset.itemLabel)}`);
      const row = holder.firstElementChild;
      qs("[data-exam-list-items]", editor).append(row);
      qs("[data-exam-list-input]", row).focus();
      markDirty();
    });
    editor.addEventListener("click", (event) => {
      const button = event.target.closest("[data-exam-list-delete]");
      if (!button) return;
      button.closest("[data-exam-list-row]").remove();
      markDirty();
    });
  });

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (submitting) return;
    const save = qs("[data-exam-editor-save]", root);
    withPendingButton(save, "儲存中…", async () => {
      submitting = true;
      let plan;
      try {
        plan = buildExamEditorPlan({
          values: collectValues(form, selectedCourseId, values),
          existingRecord: record,
          accountId: runtime?.accountId,
        });
      } catch (error) {
        submitting = false;
        setFieldError(form, error?.message || "請檢查考試資料後再試一次");
        return;
      }
      const operation = await runOperation({
        key: `exam:save:${plan.targetThingId}`,
        label: editing ? "儲存考試" : "新增考試",
        location: editing ? `考試 → ${record.exam.title} → 編輯` : "考試 → 新增",
        blockedAction: editing ? "儲存考試修改" : "建立考試",
        reason: "考試資料目前無法寫入這台裝置",
        recommendation: "輸入內容仍保留；請確認裝置儲存空間後再試一次。",
        execute: () => executeTransactionPlan(runtime.repository, plan),
      });
      if (!operation.ok) {
        submitting = false;
        return;
      }
      dirty = false;
      cleanup();
      showToast(editing ? "考試已更新" : "考試已建立");
      navigate(`/exams/${plan.targetThingId}`, { replace: true, bypassGuard: true });
    });
  });

  if (!editing) requestAnimationFrame(() => qs("[name='title']", form)?.focus());
}
