import { showToast } from "../components/feedback.js";
import { executeTransactionPlan } from "../data/transaction-plans.js";
import { runOperation, withPendingButton } from "../diagnostics/operations.js";
import { flowdayRuntime } from "../platform/runtime.js";
import { buildQuickAddCommitPlan } from "../quick-add/commit-plan.js";
import { createQuickAddPreview } from "../quick-add/preview.js";
import { MAX_SOURCE_LENGTH } from "../parser/parser-version.js";
import { navigate } from "../router.js";
import { getState } from "../state.js";
import { html, qs, raw, setHTML } from "../utils/dom.js";
import { closeSheet, openSheet } from "./sheet.js";

const TYPE_LABELS = Object.freeze({
  assignment: "作業",
  exam: "考試",
  reminder: "提醒",
});

function currentData() {
  const runtime = flowdayRuntime();
  const state = getState();
  return {
    runtime,
    courses: state.courses,
    assignments: state.assignments,
    preferences: state.preferences,
    things: runtime?.repository?.list("things") ?? [],
  };
}

function warningMarkup(warnings = []) {
  if (!warnings.length) return "";
  const visible = warnings.slice(0, 3);
  return raw(html`
    <div class="quick-add-warnings" role="status">
      ${visible.map((warning) => raw(html`<p>${warning.message}</p>`))}
    </div>
  `);
}

function courseOptions(courses, selectedId) {
  return raw(html`
    <div class="quick-add-course-options" role="radiogroup" aria-label="課程">
      <button
        class="quick-add-choice ${selectedId ? "" : "is-selected"}"
        type="button"
        role="radio"
        aria-checked="${String(!selectedId)}"
        data-quick-course=""
      >未指定</button>
      ${courses.map((course) => raw(html`
        <button
          class="quick-add-choice ${selectedId === course.id ? "is-selected" : ""}"
          type="button"
          role="radio"
          aria-checked="${String(selectedId === course.id)}"
          data-quick-course="${course.id}"
        >${course.name}</button>
      `))}
    </div>
  `);
}

function previewMarkup(preview, courses) {
  const values = preview.editable;
  const isExistingChange = preview.operation !== "create";
  return html`
    <section class="quick-add-preview" aria-labelledby="quick-add-preview-title">
      <div class="section-heading">
        <h3 id="quick-add-preview-title">建立前確認</h3>
        <span class="status-badge ${preview.canConfirm ? "is-progress" : "is-review"}">
          ${preview.canConfirm ? "可建立" : "請確認"}
        </span>
      </div>
      ${isExistingChange ? raw(html`
        <div class="inline-notice is-warning">
          這看起來是${preview.operation === "postpone" ? "延期" : preview.operation === "cancel" ? "取消" : "更新"}通知。
          為避免建立重複資料，會先保留到收件匣確認。
        </div>
      `) : ""}
      <div class="quick-add-type" role="group" aria-label="事項類型">
        ${Object.entries(TYPE_LABELS).map(([type, label]) => raw(html`
          <button
            type="button"
            class="quick-add-choice ${preview.targetType === type ? "is-selected" : ""}"
            aria-pressed="${String(preview.targetType === type)}"
            data-quick-type="${type}"
          >${label}</button>
        `))}
      </div>
      <label class="field">
        <span>名稱</span>
        <input data-quick-title type="text" maxlength="500" value="${values.title}" autocomplete="off" />
      </label>
      <div class="field">
        <span>課程</span>
        ${courseOptions(courses, values.courseId)}
      </div>
      <div class="quick-add-date-grid">
        <label class="field">
          <span>${preview.targetType === "assignment" ? "截止日期" : "日期"}</span>
          <input data-quick-date type="date" value="${values.date}" />
        </label>
        <label class="field">
          <span>時間</span>
          <input data-quick-time type="time" value="${values.time}" ${values.date ? "" : raw("disabled")} />
        </label>
      </div>
      <div class="quick-add-date-grid">
        <label class="field">
          <span>預估時間（分鐘）</span>
          <input data-quick-duration type="number" min="1" max="1440" inputmode="numeric" value="${values.estimatedMinutes ?? ""}" />
        </label>
        <div class="field">
          <span>優先程度</span>
          <div class="quick-add-priority" role="radiogroup" aria-label="優先程度">
            ${[["normal", "一般"], ["high", "重要"], ["critical", "緊急"]].map(([priority, label]) => raw(html`
              <button
                type="button"
                class="quick-add-choice ${values.priority === priority ? "is-selected" : ""}"
                role="radio"
                aria-checked="${String(values.priority === priority)}"
                data-quick-priority="${priority}"
              >${label}</button>
            `))}
          </div>
        </div>
      </div>
      <label class="field">
        <span>備註（選填）</span>
        <textarea data-quick-notes rows="2" maxlength="20000">${values.notes}</textarea>
      </label>
      ${warningMarkup(preview.warnings)}
      <p class="quick-add-privacy">內容只會由這台裝置上的 Parser 整理；建立前仍由你確認。</p>
    </section>
  `;
}

function updateChoice(group, selector, value) {
  group.querySelectorAll(selector).forEach((button) => {
    const selected = button.dataset.quickCourse === value
      || button.dataset.quickType === value
      || button.dataset.quickPriority === value;
    button.classList.toggle("is-selected", selected);
    if (button.hasAttribute("aria-pressed")) button.setAttribute("aria-pressed", String(selected));
    if (button.getAttribute("role") === "radio") button.setAttribute("aria-checked", String(selected));
  });
}

function collectEditable(sheet, preview) {
  return {
    title: qs("[data-quick-title]", sheet)?.value ?? preview.editable.title,
    courseId: qs("[data-quick-course][aria-checked='true']", sheet)?.dataset.quickCourse ?? null,
    date: qs("[data-quick-date]", sheet)?.value ?? "",
    time: qs("[data-quick-time]", sheet)?.value ?? "",
    estimatedMinutes: qs("[data-quick-duration]", sheet)?.value ?? "",
    priority: qs("[data-quick-priority][aria-checked='true']", sheet)?.dataset.quickPriority ?? "normal",
    notes: qs("[data-quick-notes]", sheet)?.value ?? "",
  };
}

function routeFor(type, id) {
  if (type === "assignment") return `/assignments/${id}`;
  if (type === "exam") return `/exams/${id}`;
  return "/calendar";
}

export function openQuickAdd({ preselectedCourseId = "" } = {}) {
  let preview = null;
  const sheet = openSheet({
    title: "快速新增",
    className: "quick-add-sheet",
    body: html`
      <div class="quick-add-source">
        <label class="field">
          <span>輸入一句話或貼上老師公告</span>
          <textarea
            data-quick-source
            rows="4"
            maxlength="${MAX_SOURCE_LENGTH}"
            placeholder="例如：包裝設計下週五交 A3 海報"
            autocomplete="off"
            autofocus
          ></textarea>
        </label>
        <div class="quick-add-source-meta">
          <span data-quick-count>0／${MAX_SOURCE_LENGTH}</span>
          <span>自動整理作業、考試與提醒</span>
        </div>
        <button class="button primary full" type="button" data-quick-analyze disabled>整理預覽</button>
      </div>
      <div data-quick-error class="field-error" role="alert" hidden></div>
      <div data-quick-preview></div>
    `,
    footer: html`
      <button class="button secondary" type="button" data-quick-inbox disabled>存到收件匣</button>
      <button class="button primary" type="button" data-quick-confirm disabled>建立</button>
    `,
  });
  const source = qs("[data-quick-source]", sheet);
  const analyze = qs("[data-quick-analyze]", sheet);
  const previewRoot = qs("[data-quick-preview]", sheet);
  const errorRoot = qs("[data-quick-error]", sheet);
  const count = qs("[data-quick-count]", sheet);
  const inboxButton = qs("[data-quick-inbox]", sheet);
  const confirmButton = qs("[data-quick-confirm]", sheet);

  const setError = (message = "") => {
    errorRoot.textContent = message;
    errorRoot.hidden = !message;
  };
  const renderPreview = () => {
    const { courses } = currentData();
    setHTML(previewRoot, previewMarkup(preview, courses));
    inboxButton.disabled = false;
    confirmButton.disabled = !preview.canConfirm || preview.operation !== "create";
    confirmButton.textContent = `建立${TYPE_LABELS[preview.targetType]}`;
    qs("[data-quick-title]", sheet)?.focus({ preventScroll: true });

    previewRoot.querySelectorAll("[data-quick-type]").forEach((button) => {
      button.addEventListener("click", () => {
        preview = Object.freeze({ ...preview, targetType: button.dataset.quickType });
        updateChoice(previewRoot, "[data-quick-type]", preview.targetType);
        confirmButton.textContent = `建立${TYPE_LABELS[preview.targetType]}`;
        confirmButton.disabled = false;
      });
    });
    previewRoot.querySelectorAll("[data-quick-course]").forEach((button) => {
      button.addEventListener("click", () => updateChoice(
        previewRoot,
        "[data-quick-course]",
        button.dataset.quickCourse,
      ));
    });
    previewRoot.querySelectorAll("[data-quick-priority]").forEach((button) => {
      button.addEventListener("click", () => updateChoice(
        previewRoot,
        "[data-quick-priority]",
        button.dataset.quickPriority,
      ));
    });
    qs("[data-quick-date]", previewRoot)?.addEventListener("change", (event) => {
      const time = qs("[data-quick-time]", previewRoot);
      time.disabled = !event.currentTarget.value;
      if (!event.currentTarget.value) time.value = "";
    });
  };

  source.addEventListener("input", () => {
    const length = source.value.length;
    count.textContent = `${length}／${MAX_SOURCE_LENGTH}`;
    analyze.disabled = !source.value.trim();
    inboxButton.disabled = !source.value.trim();
    setError();
  });

  analyze.addEventListener("click", () => withPendingButton(analyze, "整理中…", async () => {
    const { runtime, courses, assignments } = currentData();
    if (!runtime?.repository || !runtime.accountId) {
      setError("本機資料尚未準備完成，請稍後再試。");
      return;
    }
    preview = createQuickAddPreview(source.value, {
      accountId: runtime.accountId,
      courses,
      assignments,
      preferences: getState().preferences,
      reference: new Date(),
    });
    if (preselectedCourseId && !preview.editable.courseId) {
      preview = Object.freeze({
        ...preview,
        editable: Object.freeze({ ...preview.editable, courseId: preselectedCourseId }),
      });
    }
    renderPreview();
  }));

  const save = async (disposition) => {
    const data = currentData();
    if (!data.runtime?.repository || !data.runtime.accountId) {
      setError("本機資料尚未準備完成，內容仍保留在輸入框。");
      return;
    }
    if (!preview) {
      preview = createQuickAddPreview(source.value, {
        accountId: data.runtime.accountId,
        courses: data.courses,
        assignments: data.assignments,
        preferences: data.preferences,
        reference: new Date(),
      });
      if (preselectedCourseId && !preview.editable.courseId) {
        preview = Object.freeze({
          ...preview,
          editable: Object.freeze({ ...preview.editable, courseId: preselectedCourseId }),
        });
      }
    }
    const editable = collectEditable(sheet, preview);
    const plan = buildQuickAddCommitPlan({
      preview,
      editable,
      disposition,
      existingThings: data.things,
      accountId: data.runtime.accountId,
    });
    if (plan.status === "invalid") {
      setError(plan.reason === "date-required"
        ? "考試與提醒需要日期；也可以先存到收件匣。"
        : "請先填寫名稱，或把原文存到收件匣。");
      return;
    }
    const button = disposition === "inbox" ? inboxButton : confirmButton;
    await withPendingButton(button, disposition === "inbox" ? "儲存中…" : "建立中…", async () => {
      const result = await runOperation({
        key: `quick-add:${preview.id}:${disposition}`,
        label: disposition === "inbox" ? "儲存收件匣" : "建立事項",
        location: "快速新增",
        blockedAction: disposition === "inbox" ? "把內容存到收件匣" : "建立新事項",
        recommendation: "輸入內容仍保留在畫面，可修正後安全重試。",
        routeSensitive: false,
        execute: () => executeTransactionPlan(data.runtime.repository, plan),
      });
      if (!result.ok) return;
      const targetId = result.value.targetThingId || plan.targetThingId;
      closeSheet(() => {
        if (disposition === "inbox" || plan.status === "inbox") {
          showToast("已存到收件匣", {
            actionLabel: "查看",
            onAction: () => navigate("/inbox"),
          });
          return;
        }
        showToast(result.value.duplicate ? "已有相同事項" : `${TYPE_LABELS[preview.targetType]}已建立`);
        navigate(routeFor(preview.targetType, targetId));
      });
    });
  };

  inboxButton.addEventListener("click", () => save("inbox"));
  confirmButton.addEventListener("click", () => save("create"));
  return sheet;
}
