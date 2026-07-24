import { showToast } from "../components/feedback.js";
import { courseStyle } from "../components/ui.js";
import { openCoursePicker } from "../modals/course-picker.js";
import { openConfirm } from "../modals/sheet.js";
import { parseAssignmentText } from "../parser/assignment-parser.js";
import { back, navigate, setNavigationGuard } from "../router.js";
import { createAssignment, getCourse, getState, updateUi } from "../state.js";
import { html, qs, qsa, raw, setHTML, uid } from "../utils/dom.js";
import {
  QUICK_PASTE_DRAFT_STAGE,
  quickPasteDraftStage,
  quickPasteLeaveCopy,
} from "../utils/drafts.js";

function beforeUnload(event) {
  event.preventDefault();
  event.returnValue = true;
}

function setUnsaved(enabled) {
  if (enabled) window.addEventListener("beforeunload", beforeUnload);
  else window.removeEventListener("beforeunload", beforeUnload);
}

function installLeaveGuard({ getStage, onDiscard }) {
  setNavigationGuard((proceed) => {
    const stage = getStage();
    const copy = quickPasteLeaveCopy(stage);
    if (!copy) {
      setUnsaved(false);
      proceed();
      return;
    }
    openConfirm({
      ...copy,
      danger: true,
      onConfirm: () => {
        setUnsaved(false);
        setNavigationGuard(null);
        onDiscard?.();
        proceed();
      },
    });
  });
}

function confidenceBadge(item) {
  return item?.needsConfirmation
    ? raw(html`<span class="confirm-badge">需要確認</span>`)
    : "";
}

function editorRow(value, label) {
  return raw(html`
    <div class="list-editor-row" data-confirm-row data-row-id="${uid("confirm")}">
      <input type="text" value="${value}" maxlength="240" aria-label="${label}內容" />
      <button class="list-delete-button" type="button" data-confirm-delete aria-label="刪除${label}">刪除</button>
    </div>
  `);
}

function confirmList(name, label, values, item) {
  return raw(html`
    <div class="field quick-confirm-list" data-confirm-list="${name}">
      <div class="confirm-field-heading">
        <span class="field-label">${label}</span>
        ${confidenceBadge(item)}
      </div>
      <div class="list-editor-items" data-confirm-items>
        ${values.map((value) => editorRow(value, label))}
      </div>
      <button class="button ghost list-add-button" type="button" data-confirm-add>＋ 新增${label}</button>
    </div>
  `);
}

function collectList(form, name) {
  return qsa(`[data-confirm-list="${name}"] [data-confirm-row] input`, form)
    .map((input) => input.value.trim())
    .filter(Boolean);
}

export function renderQuickPaste(root) {
  const draft = getState().ui.quickPaste ?? { sourceText: "", parsed: null };
  let stage = quickPasteDraftStage({ rawText: draft.sourceText });

  setHTML(root, html`
    <div class="page editor-page quick-paste-page">
      <header class="editor-header">
        <button class="text-button" type="button" data-paste-cancel>取消</button>
        <h1>快速貼上作業</h1>
        <span></span>
      </header>

      <div class="quick-paste-intro">
        <span class="eyebrow">第一步</span>
        <h2>貼上老師傳的作業內容</h2>
        <p>Flowday 會在本機整理欄位；建立前仍會請你逐項確認。</p>
      </div>

      <form class="quick-paste-form" data-paste-form>
        <div class="field">
          <label for="teacher-assignment-text">老師公告或訊息</label>
          <textarea
            id="teacher-assignment-text"
            class="paste-area"
            maxlength="5000"
            placeholder="例如：家具設計下週五前完成模型，需附三視圖與 PDF…"
            data-paste-source
          >${draft.sourceText}</textarea>
          <div class="textarea-meta">
            <span data-paste-count>${draft.sourceText.length} / 5000</span>
            <span>內容只在目前裝置處理</span>
          </div>
        </div>
        <div class="quick-paste-actions">
          <button class="button secondary" type="button" data-paste-clipboard>貼上</button>
          <button class="button ghost" type="button" data-paste-clear>清除</button>
        </div>
        <p class="field-error" data-paste-error></p>
        <button class="button primary full" type="submit">整理內容</button>
      </form>
    </div>
  `);

  const form = qs("[data-paste-form]", root);
  const source = qs("[data-paste-source]", form);
  const count = qs("[data-paste-count]", form);
  const error = qs("[data-paste-error]", form);
  const syncDraft = () => {
    stage = quickPasteDraftStage({ rawText: source.value });
    setUnsaved(stage !== QUICK_PASTE_DRAFT_STAGE.BLANK);
    count.textContent = `${source.value.length} / 5000`;
    updateUi("quickPaste", { sourceText: source.value, parsed: null });
  };
  source.addEventListener("input", syncDraft);
  qs("[data-paste-clear]", form).addEventListener("click", () => {
    source.value = "";
    error.textContent = "";
    syncDraft();
    source.focus();
  });
  qs("[data-paste-clipboard]", form).addEventListener("click", async () => {
    try {
      const value = await navigator.clipboard.readText();
      source.value = value.slice(0, 5000);
      syncDraft();
      source.focus();
    } catch {
      showToast("Safari 未允許讀取剪貼簿，請長按輸入區貼上");
      source.focus();
    }
  });
  qs("[data-paste-cancel]", root).addEventListener("click", () => back("/"));
  installLeaveGuard({
    getStage: () => stage,
    onDiscard: () => updateUi("quickPaste", { sourceText: "", parsed: null }),
  });

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const value = source.value.trim();
    if (!value) {
      error.textContent = "請先貼上老師的作業內容";
      source.focus();
      return;
    }
    const parsed = parseAssignmentText(value, { courses: getState().courses });
    updateUi("quickPaste", { sourceText: value, parsed });
    stage = QUICK_PASTE_DRAFT_STAGE.CREATED;
    setUnsaved(false);
    setNavigationGuard(null);
    navigate("/quick-paste/confirm", { bypassGuard: true });
  });
}

export function renderQuickPasteConfirm(root) {
  const draft = getState().ui.quickPaste;
  const parsed = draft?.parsed;
  if (!parsed) {
    navigate("/quick-paste", { replace: true, bypassGuard: true });
    return;
  }
  let selectedCourseId = parsed.courseId.value;
  let stage = quickPasteDraftStage({ rawText: draft.sourceText, parsed });
  const course = getCourse(selectedCourseId);

  setHTML(root, html`
    <div class="page editor-page quick-confirm-page">
      <header class="editor-header">
        <button class="text-button" type="button" data-confirm-back>返回</button>
        <h1>確認作業</h1>
        <span></span>
      </header>

      <div class="quick-paste-intro">
        <span class="eyebrow">第二步</span>
        <h2>確認整理結果</h2>
        <p>標示「需要確認」的欄位沒有足夠資訊，請自行補充後再建立。</p>
      </div>

      <form class="editor-form quick-confirm-form" data-confirm-form novalidate>
        <section class="editor-section plain-section">
          <div class="editor-section-body form-grid">
            <div class="field">
              <div class="confirm-field-heading">
                <label for="confirm-title">作業名稱</label>
                ${confidenceBadge(parsed.title)}
              </div>
              <input id="confirm-title" name="title" value="${parsed.title.value}" maxlength="80" required />
              <span class="field-error" data-error="title"></span>
            </div>

            <div class="field">
              <div class="confirm-field-heading">
                <span class="field-label">課程</span>
                ${confidenceBadge(parsed.courseId)}
              </div>
              <input type="hidden" name="courseId" value="${selectedCourseId}" />
              <button class="picker-button" type="button" data-confirm-course style="${courseStyle(course)}">
                <span class="course-dot" aria-hidden="true"></span>
                <span data-confirm-course-label>${course?.name ?? "選擇課程"}</span>
                <span aria-hidden="true">›</span>
              </button>
              <span class="field-error" data-error="courseId"></span>
            </div>

            <div class="due-fields">
              <div class="field">
                <div class="confirm-field-heading">
                  <label for="confirm-date">截止日期</label>
                  ${confidenceBadge(parsed.dueDate)}
                </div>
                <input id="confirm-date" type="date" name="dueDate" value="${parsed.dueDate.value}" required />
                <span class="field-error" data-error="dueDate"></span>
              </div>
              <div class="field">
                <div class="confirm-field-heading">
                  <label for="confirm-time">截止時間</label>
                  ${confidenceBadge(parsed.dueTime)}
                </div>
                <input id="confirm-time" type="time" name="dueTime" value="${parsed.dueTime.value || "23:59"}" />
              </div>
            </div>
          </div>
        </section>

        ${confirmList("subtasks", "子任務", parsed.subtasks.value, parsed.subtasks)}
        ${confirmList("deliverables", "交付項目", parsed.deliverables.value, parsed.deliverables)}
        ${confirmList("requirements", "老師要求", parsed.teacherRequirements.value, parsed.teacherRequirements)}
        ${confirmList("criteria", "評分重點", parsed.gradingCriteria.value, parsed.gradingCriteria)}

        <div class="field">
          <div class="confirm-field-heading">
            <label for="confirm-notes">備註</label>
            ${confidenceBadge(parsed.notes)}
          </div>
          <textarea id="confirm-notes" name="notes" class="textarea-large">${parsed.notes.value}</textarea>
        </div>

        <button class="button primary full confirm-create-button" type="submit">建立作業</button>
      </form>
    </div>
  `);

  const form = qs("[data-confirm-form]", root);
  setUnsaved(true);
  installLeaveGuard({
    getStage: () => stage,
    onDiscard: () => updateUi("quickPaste", { sourceText: "", parsed: null }),
  });
  qs("[data-confirm-back]", root).addEventListener("click", () => back("/quick-paste"));
  qs("[data-confirm-course]", form).addEventListener("click", () => {
    openCoursePicker({
      selectedId: selectedCourseId,
      onSelect: (selected) => {
        if (!selected) return;
        selectedCourseId = selected.id;
        qs("[name='courseId']", form).value = selected.id;
        qs("[data-confirm-course-label]", form).textContent = selected.name;
        qs("[data-confirm-course]", form).style.setProperty(
          "--course-color",
          `var(--course-${selected.color})`,
        );
      },
    });
  });
  qsa("[data-confirm-list]", form).forEach((list) => {
    const labels = {
      subtasks: "子任務",
      deliverables: "交付項目",
      requirements: "老師要求",
      criteria: "評分重點",
    };
    list.addEventListener("click", (event) => {
      const remove = event.target.closest("[data-confirm-delete]");
      if (remove) {
        remove.closest("[data-confirm-row]").remove();
        return;
      }
      if (!event.target.closest("[data-confirm-add]")) return;
      const holder = document.createElement("div");
      setHTML(holder, html`${editorRow("", labels[list.dataset.confirmList])}`);
      const row = holder.firstElementChild;
      qs("[data-confirm-items]", list).append(row);
      qs("input", row).focus();
    });
  });

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    qsa("[data-error]", form).forEach((element) => {
      element.textContent = "";
    });
    const values = Object.fromEntries(new FormData(form).entries());
    const errors = {};
    if (!values.title.trim()) errors.title = "請輸入作業名稱";
    if (!selectedCourseId) errors.courseId = "請選擇課程";
    if (!values.dueDate) errors.dueDate = "請確認截止日期";
    if (Object.keys(errors).length) {
      Object.entries(errors).forEach(([name, message]) => {
        qs(`[data-error="${name}"]`, form).textContent = message;
      });
      qs(`[name="${Object.keys(errors)[0]}"]`, form)?.focus();
      return;
    }

    const id = createAssignment({
      title: values.title.trim(),
      courseId: selectedCourseId,
      dueDate: values.dueDate,
      dueTime: values.dueTime || "23:59",
      subtasks: collectList(form, "subtasks"),
      deliverables: collectList(form, "deliverables"),
      teacherRequirements: collectList(form, "requirements"),
      gradingCriteria: collectList(form, "criteria"),
      notes: values.notes.trim(),
    });
    if (!id) {
      showToast("建立失敗，請檢查必填欄位");
      return;
    }
    stage = QUICK_PASTE_DRAFT_STAGE.CREATED;
    setUnsaved(false);
    setNavigationGuard(null);
    updateUi("quickPaste", { sourceText: "", parsed: null });
    navigate(`/assignments/${id}`, { replace: true, bypassGuard: true });
    showToast("作業已建立");
  });
}
