import { showToast } from "../components/feedback.js";
import { bindDateSettingRows, courseStyle } from "../components/ui.js";
import {
  createAssignments,
  deleteAssignment,
  updateAssignment,
} from "../data/durable-actions.js";
import { runOperation, withPendingButton } from "../diagnostics/operations.js";
import { openCoursePicker } from "../modals/course-picker.js";
import { closeSheet, openConfirm, openSheet } from "../modals/sheet.js";
import { confidenceLabel } from "../parser/confidence.js";
import { buildReviewModel, parseAssignmentText } from "../parser/assignment-parser.js";
import { back, navigate, previousRoute, setNavigationGuard } from "../router.js";
import { getAssignment, getCourse, getState, updateUi } from "../state.js";
import { formatLocalDate } from "../utils/date.js";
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
      setNavigationGuard(null);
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

const REVIEW_CATEGORIES = {
  tasks: { label: "製作步驟", singular: "製作步驟" },
  deliverables: { label: "交付清單", singular: "交付項目" },
  requirements: { label: "老師要求", singular: "老師要求" },
  gradingCriteria: { label: "評分重點", singular: "評分重點" },
  notes: { label: "備註", singular: "備註" },
  reminders: { label: "提醒", singular: "提醒" },
  unknown: { label: "未分類內容", singular: "未分類內容" },
};

const INTENT_COPY = {
  create: { label: "新增作業", action: "建立作業" },
  update: { label: "補充或更新既有作業", action: "更新作業" },
  postpone: { label: "變更既有作業截止日期", action: "更新截止日期" },
  cancel: { label: "取消既有作業", action: "移至垃圾桶" },
  "course-notice": { label: "課程通知", action: "仍要建立作業" },
  "school-notice": { label: "校務通知", action: "仍要建立作業" },
  unknown: { label: "內容用途需要確認", action: "仍要建立作業" },
};

function intentCopy(parsed) {
  return INTENT_COPY[parsed?.intent?.type] ?? INTENT_COPY.unknown;
}

function confidenceBadge(item) {
  if (!item) return "";
  const label = confidenceLabel(item.confidence);
  const needsConfirmation = item.needsConfirmation || item.confidence !== "high";
  return raw(html`
    <span class="confirm-badge ${needsConfirmation ? "" : "is-recognized"}">
      ${needsConfirmation ? label : "已辨識"}
    </span>
  `);
}

function returnRoute(draft) {
  const value = draft?.returnTo ?? previousRoute() ?? "#/assignments";
  const route = String(value).replace(/^#/, "");
  return route.startsWith("/") ? route : "/assignments";
}

function reviewItem(item, category) {
  return raw(html`
    <div
      class="review-item"
      data-review-row
      data-entity-id="${item.id || uid(category)}"
      data-category="${category}"
      data-source="${item.sourceText ?? ""}"
      data-confidence="${item.confidence ?? "low"}"
      data-confirmed="${item.needsConfirmation ? "false" : "true"}"
    >
      <input
        type="text"
        value="${item.value ?? item.normalizedValue ?? ""}"
        maxlength="240"
        aria-label="${REVIEW_CATEGORIES[category].singular}內容"
        data-review-value
      />
      ${confidenceBadge(item)}
      <button
        class="task-menu-toggle"
        type="button"
        data-review-actions
        aria-label="編輯${REVIEW_CATEGORIES[category].singular}分類與來源"
      >•••</button>
    </div>
  `);
}

function reviewList(assignment, category) {
  const config = REVIEW_CATEGORIES[category];
  const items = assignment[category] ?? [];
  return raw(html`
    <details class="editor-section review-section" data-review-list="${category}">
      <summary>
        <span>${config.label}</span>
        <span class="editor-section-count" data-review-count>${items.length} 項</span>
        <span class="editor-section-chevron" aria-hidden="true">›</span>
      </summary>
      <div class="editor-section-body">
        <div class="review-items" data-review-items>
          ${items.map((item) => reviewItem(item, category))}
        </div>
        <button class="button ghost list-add-button" type="button" data-review-add>
          ＋ 新增${config.singular}
        </button>
      </div>
    </details>
  `);
}

function updateReviewCount(list) {
  const count = qsa("[data-review-row]", list).length;
  qs("[data-review-count]", list).textContent = `${count} 項`;
}

function parsedSummary(parsed) {
  const model = parsed.reviewModel;
  return raw(html`
    <div class="review-summary card">
      <div class="review-summary-heading">
        <div>
          <span class="eyebrow">整理完成</span>
          <h2>${model.multipleAssignments ? `看起來包含 ${model.assignmentCount} 份作業` : "找到 1 份作業"}</h2>
        </div>
        ${confidenceBadge({ confidence: parsed.globalConfidence, needsConfirmation: parsed.globalConfidence !== "high" })}
      </div>
      ${model.summary.map((summary, index) => raw(html`
        <label class="review-summary-assignment">
          ${model.multipleAssignments
            ? raw(html`<input type="checkbox" value="${summary.id}" data-summary-select checked />`)
            : ""}
          <span>
            <strong>${summary.title || `作業 ${index + 1}`}</strong>
            <small>
              ${summary.dueDate ? formatLocalDate(summary.dueDate) : "未找到截止日期"}
              · ${summary.counts.tasks} 個步驟
              · ${summary.counts.deliverables} 個交付項目
            </small>
          </span>
          ${summary.needsConfirmationCount
            ? raw(html`<span class="confirm-badge">${summary.needsConfirmationCount} 項需確認</span>`)
            : raw(html`<span class="confirm-badge is-recognized">已辨識</span>`)}
        </label>
      `))}
      <div class="review-summary-counts">
        ${model.summary.map((summary) => raw(html`
          <span>製作步驟 <strong>${summary.counts.tasks}</strong></span>
          <span>交付項目 <strong>${summary.counts.deliverables}</strong></span>
          <span>老師要求 <strong>${summary.counts.requirements}</strong></span>
          <span>未分類 <strong>${summary.counts.unknown}</strong></span>
        `))}
      </div>
    </div>
  `);
}

function mergeParsedAssignments(parsed, selectedIds) {
  const selected = parsed.assignments.filter((assignment) => selectedIds.includes(assignment.id));
  if (!selected.length) return parsed;
  const merged = structuredClone(selected[0]);
  for (const assignment of selected.slice(1)) {
    for (const category of Object.keys(REVIEW_CATEGORIES)) {
      merged[category] = [...(merged[category] ?? []), ...(assignment[category] ?? [])];
    }
    merged.sourceSegments.push(...assignment.sourceSegments);
    merged.warnings.push(...assignment.warnings);
  }
  merged.id = "parsed-assignment-merged";
  merged.title.needsConfirmation = true;
  merged.title.confidence = "low";
  merged.warnings.push({
    code: "manually-merged",
    message: "已合併多份候選作業，請逐項確認。",
    severity: "warning",
  });
  return {
    ...parsed,
    assignments: [merged],
    globalConfidence: "low",
    reviewModel: {
      ...parsed.reviewModel,
      assignmentCount: 1,
      multipleAssignments: false,
      summary: [{
        id: merged.id,
        title: merged.title.value,
        dueDate: merged.dueDate.value,
        counts: Object.fromEntries(
          Object.keys(REVIEW_CATEGORIES).map((category) => [category, merged[category]?.length ?? 0]),
        ),
        needsConfirmationCount: 1,
        warnings: merged.warnings,
        confidence: "low",
      }],
    },
  };
}

function applyPreselectedCourse(parsed, courseId) {
  if (!courseId) return parsed;
  const course = getCourse(courseId);
  if (!course) return parsed;
  const assignments = parsed.assignments.map((assignment) => {
    const detectedCourseId = assignment.courseCandidate.value;
    const conflict = Boolean(detectedCourseId && detectedCourseId !== courseId);
    const warning = conflict
      ? {
          code: "course-conflict",
          message: `公告看起來屬於「${assignment.courseCandidate.label}」，目前保留來源課程「${course.name}」，請確認。`,
          severity: "warning",
        }
      : null;
    return {
      ...assignment,
      courseCandidate: {
        ...assignment.courseCandidate,
        value: courseId,
        normalizedValue: courseId,
        label: course.name,
        detectedCourseId: detectedCourseId || null,
        confidence: conflict ? "medium" : "high",
        needsConfirmation: conflict,
      },
      warnings: warning
        ? [...assignment.warnings.filter((item) => item.code !== "missing-course"), warning]
        : assignment.warnings.filter((item) => item.code !== "missing-course"),
      needsConfirmation: assignment.needsConfirmation || conflict,
    };
  });
  const contextual = { ...parsed, assignments };
  contextual.reviewModel = buildReviewModel(contextual);
  return contextual;
}

function parsedAssignmentPayload(assignment, parsed) {
  return {
    title: assignment.title,
    courseId: assignment.courseId,
    dueDate: assignment.dueDate,
    dueTime: assignment.dueTime,
    subtasks: assignment.tasks.map((item) => ({ id: item.id, title: item.value })),
    deliverables: assignment.deliverables.map((item) => ({ id: item.id, title: item.value })),
    teacherRequirements: assignment.requirements.map((item) => item.value),
    gradingCriteria: assignment.gradingCriteria.map((item) => item.value),
    notes: [...assignment.notes, ...assignment.reminders, ...assignment.unknown]
      .map((item) => item.value)
      .join("\n"),
    nextTaskId: assignment.nextTaskId,
    originalAnnouncement: parsed.rawText,
    parserVersion: parsed.parserVersion,
    parsedAt: parsed.createdAt,
    sourceSegments: assignment.sourceSegments,
    parserWarnings: [...parsed.warnings, ...assignment.warnings],
  };
}

function itemText(item) {
  return String(item?.title ?? item?.value ?? item ?? "").trim();
}

function mergeUniqueItems(existing = [], incoming = []) {
  const seen = new Set();
  return [...existing, ...incoming].filter((item) => {
    const key = itemText(item).toLocaleLowerCase("zh-Hant").replace(/\s+/g, "");
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function mergeText(existing, incoming) {
  return mergeUniqueItems(
    String(existing ?? "").split("\n"),
    String(incoming ?? "").split("\n"),
  ).map(itemText).join("\n");
}

async function applyParsedChange({ draft, parsed, values }) {
  const mode = parsed.forceCreate ? "create" : parsed.intent?.type ?? "create";
  const targetId = draft.targetAssignmentId;
  if (mode === "create" || !targetId) {
    return {
      mode: "create",
      ids: await createAssignments(values.map((assignment) => parsedAssignmentPayload(assignment, parsed))),
    };
  }
  const existing = getAssignment(targetId);
  if (!existing) throw new Error("要更新的作業已不存在");
  if (mode === "cancel") {
    const removed = await deleteAssignment(targetId);
    if (!removed) throw new Error("作業無法移至垃圾桶");
    return { mode, ids: [targetId] };
  }

  const incoming = parsedAssignmentPayload(values[0], parsed);
  const changed = {
    title: existing.title,
    courseId: existing.courseId,
    dueDate: incoming.dueDate || undefined,
    dueTime: incoming.dueDate ? incoming.dueTime : undefined,
    subtasks: mergeUniqueItems(existing.subtasks, incoming.subtasks),
    deliverables: mergeUniqueItems(existing.deliverables, incoming.deliverables),
    teacherRequirements: mergeUniqueItems(existing.teacherRequirements, incoming.teacherRequirements),
    gradingCriteria: mergeUniqueItems(existing.gradingCriteria, incoming.gradingCriteria),
    notes: mergeText(existing.notes, incoming.notes),
    nextTaskId: existing.nextStepId || incoming.nextTaskId,
    originalAnnouncement: mergeText(existing.originalAnnouncement, parsed.rawText),
    parserVersion: parsed.parserVersion,
    parsedAt: parsed.createdAt,
    sourceSegments: [...(existing.sourceSegments ?? []), ...(incoming.sourceSegments ?? [])],
    parserWarnings: [...(existing.parserWarnings ?? []), ...incoming.parserWarnings],
  };
  const updated = await updateAssignment(targetId, changed);
  if (!updated) throw new Error("作業更新失敗");
  return { mode, ids: [targetId] };
}

export function renderQuickPaste(root) {
  const draft = getState().ui.quickPaste ?? { sourceText: "", parsed: null };
  const fallback = returnRoute(draft);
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
            class="paste-area ${draft.sourceText.trim() ? "has-content" : ""}"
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
          <button class="button ghost" type="button" data-paste-clear ${draft.sourceText.trim() ? "" : raw("hidden")}>清除</button>
        </div>
        <p class="field-error" data-paste-error></p>
        <button class="button primary full" type="submit" data-paste-submit ${draft.sourceText.trim() ? "" : raw("disabled")}>整理內容</button>
      </form>
    </div>
  `);

  const form = qs("[data-paste-form]", root);
  const source = qs("[data-paste-source]", form);
  const count = qs("[data-paste-count]", form);
  const error = qs("[data-paste-error]", form);
  const submit = qs("[data-paste-submit]", form);
  const clear = qs("[data-paste-clear]", form);
  const resizeTextarea = () => {
    source.style.height = "auto";
    const minimum = source.value.trim() ? 240 : 160;
    source.style.height = `${Math.min(Math.max(source.scrollHeight, minimum), 420)}px`;
    source.style.overflowY = source.scrollHeight > 420 ? "auto" : "hidden";
    source.classList.toggle("has-content", Boolean(source.value.trim()));
  };
  const syncDraft = () => {
    stage = quickPasteDraftStage({ rawText: source.value });
    setUnsaved(stage !== QUICK_PASTE_DRAFT_STAGE.BLANK);
    count.textContent = `${source.value.length} / 5000`;
    submit.disabled = !source.value.trim();
    clear.hidden = !source.value.trim();
    resizeTextarea();
    updateUi("quickPaste", {
      sourceText: source.value,
      parsed: null,
      stage: "input",
      returnTo: fallback,
      preselectedCourseId: draft.preselectedCourseId ?? "",
    });
  };
  resizeTextarea();
  source.addEventListener("input", syncDraft);
  clear.addEventListener("click", () => {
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
  qs("[data-paste-cancel]", root).addEventListener("click", () => back(fallback));
  installLeaveGuard({
    getStage: () => stage,
    onDiscard: () => updateUi("quickPaste", {
      sourceText: "",
      parsed: null,
      stage: "input",
      returnTo: fallback,
      preselectedCourseId: "",
    }),
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const value = source.value.trim();
    if (!value) {
      error.textContent = "請先貼上老師的作業內容";
      source.focus();
      return;
    }
    const submit = qs("[type='submit']", form);
    const result = await withPendingButton(submit, "整理中…", () => runOperation({
      key: "parser:organize",
      label: "整理貼上內容",
      issueType: "parser-failed",
      location: "快速貼上作業 → 貼上內容",
      blockedAction: "整理老師公告",
      reason: "本機整理程序無法完成",
      recommendation: "原文已保留；可縮短內容或修正格式後重新整理。",
      timeoutMs: 3000,
      execute: async ({ signal }) => {
        await new Promise((resolve) => requestAnimationFrame(resolve));
        if (signal.aborted) return null;
        return parseAssignmentText(value, {
          courses: getState().courses,
          assignments: getState().assignments,
        });
      },
    }));
    if (!result.ok || !result.value?.assignments?.length) {
      error.textContent = result.timeout
        ? "整理時間過長，原文已保留，請縮短內容後再試一次"
        : "目前無法整理內容，原文已保留";
      source.focus();
      return;
    }
    let parsed = result.value;
    parsed = applyPreselectedCourse(parsed, draft.preselectedCourseId);
    updateUi("quickPaste", {
      sourceText: value,
      parsed,
      stage: "summary",
      selectedAssignmentIds: parsed.assignments.map((assignment) => assignment.id),
      returnTo: fallback,
    });
    stage = QUICK_PASTE_DRAFT_STAGE.CREATED;
    setUnsaved(false);
    setNavigationGuard(null);
    navigate("/quick-paste/confirm", { replace: true, bypassGuard: true });
  });
}

export function renderQuickPasteConfirm(root) {
  const draft = getState().ui.quickPaste;
  const parsed = draft?.parsed;
  if (!parsed) {
    navigate("/quick-paste", { replace: true, bypassGuard: true });
    return;
  }
  let stage = quickPasteDraftStage({ rawText: draft.sourceText, parsed });
  const fallback = returnRoute(draft);

  if (draft.stage === "complete" && draft.createdIds?.length) {
    renderCreated(root, draft, fallback);
    return;
  }
  if (draft.stage !== "review") {
    renderSummary(root, draft, fallback);
    return;
  }
  const copy = intentCopy(parsed);
  const operationMode = parsed.forceCreate ? "create" : parsed.intent?.type ?? "create";

  setHTML(root, html`
    <div class="page editor-page quick-confirm-page">
      <header class="editor-header">
        <button class="text-button" type="button" data-confirm-cancel>取消</button>
        <h1>確認與修正</h1>
        <span></span>
      </header>

      <div class="quick-paste-intro">
        <span class="eyebrow">第三步</span>
        <h2>確認作業內容</h2>
        <p>先看緊湊摘要，需要修改時再展開區塊；所有內容建立前都能調整。</p>
      </div>

      <form id="quick-confirm-form" class="editor-form quick-confirm-form quick-paste-review" data-confirm-form novalidate>
        ${parsed.assignments.map((assignment, index) => reviewAssignment(assignment, index))}
      </form>
      <footer class="quick-paste-footer">
        <button
          class="button ${operationMode === "cancel" ? "danger" : "primary"} full confirm-create-button"
          type="submit"
          form="quick-confirm-form"
        >
          ${operationMode === "create" ? "建立作業" : copy.action}
        </button>
      </footer>
    </div>
  `);

  const form = qs("[data-confirm-form]", root);
  setUnsaved(true);
  installLeaveGuard({
    getStage: () => stage,
    onDiscard: () => updateUi("quickPaste", {
      sourceText: "",
      parsed: null,
      stage: "input",
      returnTo: fallback,
      preselectedCourseId: "",
    }),
  });
  qs("[data-confirm-cancel]", root).addEventListener("click", () => back(fallback));
  bindDateSettingRows(form);
  bindReviewForm(form);

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const values = collectReviewValues(form, parsed);
    if (!values) return;
    const perform = async () => {
      const submit = qs(".confirm-create-button", root);
      const pendingLabel = operationMode === "create"
        ? "建立中…"
        : operationMode === "cancel"
          ? "移動中…"
          : "更新中…";
      const result = await withPendingButton(submit, pendingLabel, async () => runOperation({
        key: `quick-paste:${operationMode}`,
        label: `${copy.action}整理結果`,
        issueType: operationMode === "create" ? "assignment-create-failed" : "assignment-update-failed",
        location: "快速貼上作業 → 確認與修正",
        blockedAction: copy.action,
        reason: `${copy.action}無法完成`,
        recommendation: "整理結果與原文已保留；請確認內容後再試一次。",
        execute: () => applyParsedChange({ draft, parsed, values }),
      }));
      if (!result.ok) {
        showToast(`${copy.action}失敗，內容仍保留`);
        return;
      }
      const { ids, mode } = result.value;
      stage = QUICK_PASTE_DRAFT_STAGE.CREATED;
      setUnsaved(false);
      setNavigationGuard(null);
      if (mode === "create") {
        updateUi("quickPaste", {
          ...draft,
          stage: "complete",
          createdIds: ids,
          created: true,
        });
        renderQuickPasteConfirm(root);
        return;
      }
      updateUi("quickPaste", {
        sourceText: "",
        parsed: null,
        stage: "input",
        createdIds: [],
        created: false,
        returnTo: fallback,
        preselectedCourseId: "",
      });
      if (mode === "cancel") {
        showToast("作業已移至垃圾桶，可從資料管理復原");
        navigate(fallback, { replace: true, bypassGuard: true });
      } else {
        showToast("作業已更新");
        navigate(`/assignments/${ids[0]}`, { replace: true, bypassGuard: true });
      }
    };
    if (operationMode === "cancel") {
      const target = getAssignment(draft.targetAssignmentId);
      openConfirm({
        title: `要取消「${target?.title ?? "這份作業"}」嗎？`,
        message: "作業會移至垃圾桶，不會立即永久刪除；你可以從資料管理復原。",
        confirmLabel: "移至垃圾桶",
        danger: true,
        onConfirm: perform,
      });
      return;
    }
    await perform();
  });
}

function renderSummary(root, draft, fallback) {
  const parsed = draft.parsed;
  const copy = intentCopy(parsed);
  const matches = parsed.existingAssignmentMatches ?? [];
  const requiresExisting = ["update", "postpone", "cancel"].includes(parsed.intent?.type);
  const canApplyExisting = requiresExisting && matches.length > 0;
  setHTML(root, html`
    <div class="page editor-page quick-confirm-page">
      <header class="editor-header">
        <button class="text-button" type="button" data-summary-cancel>取消</button>
        <h1>整理摘要</h1>
        <span></span>
      </header>
      <div class="quick-paste-intro">
        <span class="eyebrow">第二步</span>
        <h2>整理完成</h2>
        <p>Flowday 只整理可辨識內容；不確定的資訊會保留給你確認。</p>
      </div>
      <section class="parser-intent card" aria-labelledby="parser-intent-title">
        <div>
          <span class="eyebrow">內容用途</span>
          <h2 id="parser-intent-title">${copy.label}</h2>
          <p>${canApplyExisting
            ? "Flowday 找到可能的既有作業；確認後才會套用，不會直接覆蓋。"
            : parsed.shouldCreate
              ? "內容會先進入確認頁，不會直接建立。"
              : "這段內容不像明確的新作業；只有你明確選擇後才會繼續建立。"}</p>
        </div>
        ${canApplyExisting
          ? raw(html`
              <fieldset class="existing-match-list">
                <legend>選擇要更新的作業</legend>
                ${matches.map((match, index) => raw(html`
                  <label class="option-row">
                    <input
                      type="radio"
                      name="existing-assignment"
                      value="${match.assignmentId}"
                      ${index === 0 ? raw("checked") : ""}
                    />
                    <span>
                      <strong>${match.title}</strong>
                      <small>${match.confidence === "high" ? "高度符合" : "建議確認"}</small>
                    </span>
                  </label>
                `))}
              </fieldset>
            `)
          : ""}
      </section>
      ${parsedSummary(parsed)}
      ${parsed.warnings.length
        ? raw(html`<div class="parser-warning-list">${parsed.warnings.map((warning) => raw(html`<p>${warning.message}</p>`))}</div>`)
        : ""}
      <div class="stack review-summary-actions">
        <button class="button primary full" type="button" data-summary-review>
          ${canApplyExisting ? `${copy.action}前確認` : parsed.shouldCreate ? "確認與修正" : copy.action}
        </button>
        ${parsed.assignments.length > 1
          ? raw(html`<button class="button secondary full" type="button" data-summary-merge>合併成一份</button>`)
          : ""}
        <button class="button ghost full" type="button" data-summary-edit-source>返回修改原文</button>
      </div>
    </div>
  `);
  setUnsaved(true);
  installLeaveGuard({
    getStage: () => QUICK_PASTE_DRAFT_STAGE.REVIEW,
    onDiscard: () => updateUi("quickPaste", {
      sourceText: "",
      parsed: null,
      stage: "input",
      returnTo: fallback,
      preselectedCourseId: "",
    }),
  });
  qs("[data-summary-cancel]", root).addEventListener("click", () => back(fallback));
  const selectedIds = () => {
    const checkboxes = qsa("[data-summary-select]", root);
    return checkboxes.length
      ? checkboxes.filter((input) => input.checked).map((input) => input.value)
      : parsed.assignments.map((assignment) => assignment.id);
  };
  qs("[data-summary-review]", root).addEventListener("click", () => {
    const selected = selectedIds();
    if (!selected.length) {
      showToast("請至少選擇一份作業");
      return;
    }
    const targetAssignmentId = qs('input[name="existing-assignment"]:checked', root)?.value ?? "";
    const forceCreate = !parsed.shouldCreate || (requiresExisting && !targetAssignmentId);
    updateUi("quickPaste", {
      ...draft,
      stage: "review",
      parsed: {
        ...parsed,
        forceCreate,
        assignments: parsed.assignments.filter((assignment) => selected.includes(assignment.id)),
      },
      targetAssignmentId,
      selectedAssignmentIds: selected,
    });
    renderQuickPasteConfirm(root);
  });
  qs("[data-summary-merge]", root)?.addEventListener("click", () => {
    const selected = selectedIds();
    if (selected.length < 2) {
      showToast("請至少選擇兩份作業再合併");
      return;
    }
    updateUi("quickPaste", {
      ...draft,
      stage: "review",
      parsed: mergeParsedAssignments(parsed, selected),
      selectedAssignmentIds: selected,
    });
    renderQuickPasteConfirm(root);
  });
  qs("[data-summary-edit-source]", root).addEventListener("click", () => {
    setUnsaved(false);
    setNavigationGuard(null);
    updateUi("quickPaste", { ...draft, parsed: null, stage: "input" });
    navigate("/quick-paste", { replace: true, bypassGuard: true });
  });
}

function reviewAssignment(assignment, index) {
  const course = getCourse(assignment.courseCandidate.value);
  return raw(html`
    <section class="parsed-assignment-review" data-review-assignment="${assignment.id}">
      ${index
        ? raw(html`<div class="section-heading"><h2>作業 ${index + 1}</h2></div>`)
        : ""}
      <details class="editor-section" open>
        <summary>
          <span>基本資料</span>
          <span class="editor-section-count">4 項</span>
          <span class="editor-section-chevron" aria-hidden="true">›</span>
        </summary>
        <div class="editor-section-body form-grid">
          <div class="field" data-review-field="title">
            <div class="confirm-field-heading">
              <label>作業名稱</label>
              ${confidenceBadge(assignment.title)}
            </div>
            <input data-review-title value="${assignment.title.value}" maxlength="80" required />
            <span class="field-error"></span>
          </div>
          <div class="field" data-review-field="courseId">
            <div class="confirm-field-heading">
              <span class="field-label">課程</span>
              ${confidenceBadge(assignment.courseCandidate)}
            </div>
            <input type="hidden" data-review-course-id value="${assignment.courseCandidate.value}" />
            <button class="picker-button" type="button" data-review-course style="${courseStyle(course)}">
              <span class="course-dot" aria-hidden="true"></span>
              <span data-review-course-label>${course?.name ?? "選擇課程"}</span>
              <span aria-hidden="true">›</span>
            </button>
            <span class="field-error"></span>
          </div>
          <div class="date-settings card">
            <label class="date-setting-row field" data-review-field="dueDate">
              <span>截止日期</span>
              <input type="date" data-review-date value="${assignment.dueDate.value}" aria-label="截止日期" />
              <span class="date-setting-value" data-date-setting-value aria-hidden="true"></span>
              <span class="field-error"></span>
              <span class="date-setting-chevron" aria-hidden="true">›</span>
            </label>
            <label class="date-setting-row field">
              <span>截止時間</span>
              <input type="time" data-review-time value="${assignment.dueTime.value}" aria-label="截止時間" />
              <span class="date-setting-value" data-date-setting-value aria-hidden="true"></span>
              <span class="date-setting-chevron" aria-hidden="true">›</span>
            </label>
          </div>
          <div class="field">
            <span class="field-label">下一步</span>
            <input type="hidden" data-review-next-task value="${assignment.nextTaskId ?? ""}" />
            <button class="picker-button" type="button" data-pick-next-task>
              <span data-next-task-label>
                ${assignment.tasks.find((task) => task.id === assignment.nextTaskId)?.value ?? "稍後再選"}
              </span>
              <span aria-hidden="true">›</span>
            </button>
          </div>
        </div>
      </details>
      ${Object.keys(REVIEW_CATEGORIES).map((category) => reviewList(assignment, category))}
      ${assignment.warnings.length
        ? raw(html`
            <details class="detail-disclosure parser-warning-disclosure">
              <summary>解析提醒 <span>${assignment.warnings.length}</span></summary>
              <div class="detail-disclosure-body parser-warning-list">
                ${assignment.warnings.map((warning) => raw(html`<p>${warning.message}</p>`))}
              </div>
            </details>
          `)
        : ""}
    </section>
  `);
}

function bindReviewForm(form) {
  qsa("[data-review-assignment]", form).forEach((section) => {
    qs("[data-review-course]", section).addEventListener("click", () => {
      const input = qs("[data-review-course-id]", section);
      openCoursePicker({
        selectedId: input.value,
        onSelect: (selected) => {
          if (!selected) return;
          input.value = selected.id;
          qs("[data-review-course-label]", section).textContent = selected.name;
          qs("[data-review-course]", section).style.setProperty("--course-color", `var(--course-${selected.color})`);
        },
      });
    });
    qs("[data-pick-next-task]", section).addEventListener("click", () => openNextTaskPicker(section));
    qsa("[data-review-list]", section).forEach((list) => {
      qs("[data-review-add]", list).addEventListener("click", () => {
        const category = list.dataset.reviewList;
        const holder = document.createElement("div");
        setHTML(holder, html`${reviewItem({
          id: uid(category),
          value: "",
          sourceText: "使用者新增",
          confidence: "high",
          needsConfirmation: false,
        }, category)}`);
        const row = holder.firstElementChild;
        qs("[data-review-items]", list).append(row);
        updateReviewCount(list);
        qs("[data-review-value]", row).focus();
      });
    });
  });
  form.addEventListener("click", (event) => {
    const button = event.target.closest("[data-review-actions]");
    if (!button) return;
    openReviewItemActions(button.closest("[data-review-row]"), form);
  });
}

function openNextTaskPicker(section) {
  const rows = qsa('[data-review-list="tasks"] [data-review-row]', section);
  const sheet = openSheet({
    title: "要先從哪一項開始？",
    body: html`
      <div class="option-list">
        ${rows.map((row) => raw(html`
          <button class="option-row" type="button" data-next-option="${row.dataset.entityId}">
            ${qs("[data-review-value]", row).value || "未命名步驟"}
          </button>
        `))}
        <button class="option-row" type="button" data-next-option="">稍後再選</button>
      </div>
    `,
  });
  qsa("[data-next-option]", sheet).forEach((button) => {
    button.addEventListener("click", () => {
      qs("[data-review-next-task]", section).value = button.dataset.nextOption;
      qs("[data-next-task-label]", section).textContent = button.textContent.trim();
      closeSheet();
    });
  });
}

function openReviewItemActions(row, form) {
  const category = row.dataset.category;
  const value = qs("[data-review-value]", row).value || REVIEW_CATEGORIES[category].singular;
  const sheet = openSheet({
    title: "整理項目",
    body: html`
      <div class="confirm-copy">
        <h3>${value}</h3>
        <p>${row.dataset.confirmed === "true" ? "這項內容已確認。" : "這項內容建議確認。"}</p>
      </div>
      <div class="option-list">
        <button class="option-row" type="button" data-review-action="source">查看來源</button>
        <button class="option-row" type="button" data-review-action="confirm">標示確認</button>
        <button class="option-row" type="button" data-review-action="category">更改分類</button>
        <button class="option-row danger-text" type="button" data-review-action="delete">刪除</button>
      </div>
    `,
  });
  qsa("[data-review-action]", sheet).forEach((button) => {
    button.addEventListener("click", () => {
      const action = button.dataset.reviewAction;
      if (action === "source") {
        const sourceText = row.dataset.source || "這項內容由使用者新增，沒有原文來源。";
        closeSheet(() => {
          const sourceSheet = openSheet({
            title: "原文來源",
            body: html`<blockquote class="source-quote">${sourceText}</blockquote>`,
            footer: html`<button class="button primary full" type="button" data-source-close>完成</button>`,
          });
          qs("[data-source-close]", sourceSheet.parentElement).addEventListener("click", () => closeSheet());
        });
      } else if (action === "confirm") {
        row.dataset.confirmed = "true";
        qs(".confirm-badge", row)?.remove();
        closeSheet();
      } else if (action === "category") {
        closeSheet(() => openCategoryPicker(row, form));
      } else if (action === "delete") {
        const list = row.closest("[data-review-list]");
        row.remove();
        updateReviewCount(list);
        closeSheet();
      }
    });
  });
}

function openCategoryPicker(row, form) {
  const sheet = openSheet({
    title: "更改分類",
    body: html`
      <div class="option-list">
        ${Object.entries(REVIEW_CATEGORIES).map(([category, config]) => raw(html`
          <button class="option-row" type="button" data-category-option="${category}">
            <span>${config.label}</span>
            <span class="option-check">${category === row.dataset.category ? "✓" : ""}</span>
          </button>
        `))}
      </div>
    `,
  });
  qsa("[data-category-option]", sheet).forEach((button) => {
    button.addEventListener("click", () => {
      const oldList = row.closest("[data-review-list]");
      const assignment = row.closest("[data-review-assignment]");
      const newList = qs(`[data-review-list="${button.dataset.categoryOption}"]`, assignment);
      row.dataset.category = button.dataset.categoryOption;
      qs("[data-review-items]", newList).append(row);
      updateReviewCount(oldList);
      updateReviewCount(newList);
      closeSheet();
    });
  });
}

function collectReviewValues(form, parsed) {
  let firstInvalid = null;
  const values = qsa("[data-review-assignment]", form).map((section) => {
    qsa(".field-error", section).forEach((error) => {
      error.textContent = "";
    });
    const title = qs("[data-review-title]", section).value.trim();
    const courseId = qs("[data-review-course-id]", section).value;
    const dueDate = qs("[data-review-date]", section).value;
    const invalid = [
      [title, "title", "請輸入作業名稱"],
      [courseId, "courseId", "請選擇課程"],
    ].find(([value]) => !value);
    if (invalid) {
      const field = qs(`[data-review-field="${invalid[1]}"]`, section);
      qs(".field-error", field).textContent = invalid[2];
      firstInvalid ??= field;
    }
    const original = parsed.assignments.find(
      (assignment) => assignment.id === section.dataset.reviewAssignment,
    );
    const categories = Object.fromEntries(
      Object.keys(REVIEW_CATEGORIES).map((category) => [
        category,
        qsa(`[data-review-row][data-category="${category}"]`, section)
          .map((row) => ({
            id: row.dataset.entityId,
            value: qs("[data-review-value]", row).value.trim(),
            sourceText: row.dataset.source,
            confidence: row.dataset.confidence,
            needsConfirmation: row.dataset.confirmed !== "true",
            category,
          }))
          .filter((item) => item.value),
      ]),
    );
    return {
      title,
      courseId,
      dueDate,
      dueTime: qs("[data-review-time]", section).value,
      nextTaskId: qs("[data-review-next-task]", section).value || null,
      sourceSegments: original.sourceSegments,
      warnings: original.warnings,
      ...categories,
    };
  });
  if (firstInvalid) {
    firstInvalid.closest("details")?.setAttribute("open", "");
    firstInvalid.scrollIntoView({ block: "center", behavior: "smooth" });
    firstInvalid.querySelector("input, button")?.focus();
    return null;
  }
  return values;
}

function renderCreated(root, draft, fallback) {
  const firstId = draft.createdIds[0];
  setUnsaved(false);
  setNavigationGuard(null);
  setHTML(root, html`
    <div class="page editor-page quick-created-page">
      <header class="editor-header">
        <span></span>
        <h1>建立完成</h1>
        <span></span>
      </header>
      <div class="quick-created-card card">
        <span class="success-symbol">✓</span>
        <h2>${draft.createdIds.length > 1 ? `${draft.createdIds.length} 份作業已建立` : "作業已建立"}</h2>
        <p>原始公告、整理來源與需要確認的提醒已一併保留。</p>
      </div>
      <div class="stack">
        <button class="button primary full" type="button" data-created-view>查看作業</button>
        ${draft.createdIds.length === 1
          ? raw(html`<button class="button secondary full" type="button" data-created-edit>立即完整編輯</button>`)
          : ""}
        <button class="button ghost full" type="button" data-created-done>完成並返回</button>
      </div>
    </div>
  `);
  const clearDraft = () => updateUi("quickPaste", {
    sourceText: "",
    parsed: null,
    stage: "input",
    createdIds: [],
    created: false,
    returnTo: fallback,
    preselectedCourseId: "",
  });
  qs("[data-created-view]", root).addEventListener("click", () => {
    clearDraft();
    navigate(`/assignments/${firstId}`, { replace: true, bypassGuard: true });
  });
  qs("[data-created-edit]", root)?.addEventListener("click", () => {
    clearDraft();
    navigate(`/assignments/${firstId}/edit`, { replace: true, bypassGuard: true });
  });
  qs("[data-created-done]", root).addEventListener("click", () => {
    clearDraft();
    navigate(fallback, { replace: true, bypassGuard: true });
    showToast("作業已建立");
  });
}
