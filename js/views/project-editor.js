import { icon } from "../components/icons.js";
import { missingEntityPage } from "../components/ui.js";
import { runOperation } from "../diagnostics/operations.js";
import { openConfirm } from "../modals/sheet.js";
import {
  loadProjectStructure,
  saveProjectStructure,
} from "../projects/project-service.js";
import { selectProjectProgress } from "../projects/project-domain.js";
import { flowdayRuntime } from "../platform/runtime.js";
import { back, navigate, setNavigationGuard } from "../router.js";
import { getAssignment } from "../state.js";
import { html, qs, raw, setHTML } from "../utils/dom.js";

function uuid() {
  if (!globalThis.crypto?.randomUUID) throw new Error("目前瀏覽器無法建立安全識別碼");
  return globalThis.crypto.randomUUID();
}

function cloneProjectDraft(structure) {
  return {
    stages: structure.stages.map((stage) => ({
      id: stage.thing.id,
      title: stage.thing.title,
      status: stage.thing.status,
      dueDate: stage.thing.due_date ?? "",
      estimatedMinutes: stage.detail.estimated_minutes ?? "",
      dependencyIds: [...stage.detail.dependency_ids],
      sortOrder: stage.thing.sort_order,
    })),
    tasks: structure.tasks.map((task) => ({
      id: task.id,
      title: task.content,
      completed: task.completed,
      stageId: task.stage_id ?? "",
      scheduledDate: task.scheduled_date ?? "",
      dueDate: task.due_date ?? "",
      dueTime: task.due_time ?? "",
      estimatedMinutes: task.estimated_minutes ?? "",
      actualMinutes: task.actual_minutes ?? "",
      assignee: task.assignee ?? "",
      dependencyIds: [...task.dependency_ids],
      sortOrder: task.sort_order,
    })),
  };
}

function dependencyChoices(items, selectedIds, currentId, kind, labelOf) {
  const candidates = items.filter((item) => item.id !== currentId);
  return candidates.length ? raw(html`
    <div class="project-dependency-list" role="group" aria-label="前置${kind}">
      ${candidates.map((item) => raw(html`
        <label>
          <input
            type="checkbox"
            data-project-dependency="${kind}"
            data-owner-id="${currentId}"
            value="${item.id}"
            ${selectedIds.includes(item.id) ? raw("checked") : ""}
          />
          <span>${labelOf(item)}</span>
        </label>
      `))}
    </div>
  `) : raw(html`<p class="section-note">目前沒有其他項目可設為前置條件。</p>`);
}

function stageCard(stage, stages, tasks) {
  const stageTaskCount = tasks.filter((task) => task.stageId === stage.id).length;
  return raw(html`
    <details class="editor-section project-editor-item" data-project-stage="${stage.id}" open>
      <summary>
        <span>${stage.title || "未命名階段"}</span>
        <span class="editor-section-count">${stageTaskCount} 項任務</span>
        <span class="editor-section-chevron" aria-hidden="true">›</span>
      </summary>
      <div class="editor-section-body form-grid">
        <div class="field"><label>階段名稱<input data-project-field data-kind="stage" data-id="${stage.id}" data-field="title" value="${stage.title}" maxlength="240" required></label></div>
        <div class="field"><label>階段截止<input data-project-field data-kind="stage" data-id="${stage.id}" data-field="dueDate" type="date" value="${stage.dueDate}"></label></div>
        <div class="field"><label>預估時間（分鐘）<input data-project-field data-kind="stage" data-id="${stage.id}" data-field="estimatedMinutes" type="number" inputmode="numeric" min="0" max="5256000" value="${stage.estimatedMinutes}"></label></div>
        <div class="field">
          <span class="field-label">前置階段</span>
          ${dependencyChoices(stages, stage.dependencyIds, stage.id, "stage", (item) => item.title || "未命名階段")}
        </div>
        <button class="button ghost danger-text" type="button" data-project-remove-stage="${stage.id}">移除階段</button>
      </div>
    </details>
  `);
}

function taskCard(task, stages, tasks) {
  return raw(html`
    <details class="editor-section project-editor-item" data-project-task="${task.id}">
      <summary>
        <span>${task.title || "未命名子任務"}</span>
        <span class="editor-section-count">${task.completed ? "已完成" : "未完成"}</span>
        <span class="editor-section-chevron" aria-hidden="true">›</span>
      </summary>
      <div class="editor-section-body form-grid">
        <div class="field"><label>子任務名稱<input data-project-field data-kind="task" data-id="${task.id}" data-field="title" value="${task.title}" maxlength="500" required></label></div>
        <div class="field"><label>所屬階段<select data-project-field data-kind="task" data-id="${task.id}" data-field="stageId"><option value="">未分階段</option>${stages.map((stage) => raw(html`<option value="${stage.id}" ${task.stageId === stage.id ? "selected" : ""}>${stage.title || "未命名階段"}</option>`))}</select></label></div>
        <div class="project-date-grid">
          <label>安排日期<input data-project-field data-kind="task" data-id="${task.id}" data-field="scheduledDate" type="date" value="${task.scheduledDate}"></label>
          <label>截止日期<input data-project-field data-kind="task" data-id="${task.id}" data-field="dueDate" type="date" value="${task.dueDate}"></label>
          <label>截止時間<input data-project-field data-kind="task" data-id="${task.id}" data-field="dueTime" type="time" value="${task.dueTime}" ${task.dueDate ? "" : "disabled"}></label>
        </div>
        <div class="project-date-grid">
          <label>預估分鐘<input data-project-field data-kind="task" data-id="${task.id}" data-field="estimatedMinutes" type="number" inputmode="numeric" min="0" max="5256000" value="${task.estimatedMinutes}"></label>
          <label>實際分鐘<input data-project-field data-kind="task" data-id="${task.id}" data-field="actualMinutes" type="number" inputmode="numeric" min="0" max="5256000" value="${task.actualMinutes}"></label>
        </div>
        <div class="field"><label>負責人<input data-project-field data-kind="task" data-id="${task.id}" data-field="assignee" value="${task.assignee}" maxlength="120" autocomplete="off"></label></div>
        <div class="field">
          <span class="field-label">前置子任務</span>
          ${dependencyChoices(tasks, task.dependencyIds, task.id, "task", (item) => item.title || "未命名子任務")}
        </div>
        <button class="button ghost danger-text" type="button" data-project-remove-task="${task.id}">移除子任務</button>
      </div>
    </details>
  `);
}

export function projectEditorMarkup({ assignment, structure, draft }) {
  const progress = selectProjectProgress({ ...structure, stages: structure.stages, tasks: structure.tasks });
  return html`
    <div class="page editor-page project-editor-page">
      <header class="editor-header">
        <button class="text-button" type="button" data-project-cancel>取消</button>
        <h1>專案規劃</h1>
        <button class="text-button" type="button" data-project-save>儲存</button>
      </header>
      <div class="project-editor-summary">
        <span>${assignment.title}</span>
        <strong>${progress.percent == null ? "尚未設定進度" : `${progress.percent}%`}</strong>
      </div>
      <div class="editor-form" data-project-editor-form>
        <p class="form-error-summary" data-project-error role="alert" tabindex="-1" hidden></p>
        <section class="project-editor-group" aria-labelledby="project-stages-heading">
          <div class="section-heading"><h2 id="project-stages-heading">專案階段</h2><span class="section-count">${draft.stages.length} 階段</span></div>
          ${draft.stages.map((stage) => stageCard(stage, draft.stages, draft.tasks))}
          <button class="button secondary full" type="button" data-project-add-stage>＋ 新增階段</button>
        </section>
        <section class="project-editor-group" aria-labelledby="project-tasks-heading">
          <div class="section-heading"><h2 id="project-tasks-heading">子任務</h2><span class="section-count">${draft.tasks.length} 項</span></div>
          ${draft.tasks.map((task) => taskCard(task, draft.stages, draft.tasks))}
          <button class="button secondary full" type="button" data-project-add-task>＋ 新增子任務</button>
        </section>
        <p class="section-note">儲存前會檢查缺少的前置項目與循環依賴；驗證失敗時不會寫入任何一半資料。</p>
      </div>
    </div>
  `;
}

export function renderProjectEditor(root, assignmentId) {
  const runtime = flowdayRuntime();
  const repository = runtime?.repository;
  const assignment = getAssignment(assignmentId);
  const structure = repository ? loadProjectStructure(repository, assignmentId) : null;
  if (!assignment || !structure) {
    setHTML(root, missingEntityPage({
      title: "專案規劃",
      heading: assignment ? "本機資料層尚未完成準備" : "找不到這份作業",
      description: "原作業與子任務仍安全保留，請返回作業詳情後重試。",
      fallback: assignment ? `/assignments/${assignment.id}` : "/assignments",
      actionLabel: "返回作業",
    }));
    return;
  }
  const draft = cloneProjectDraft(structure);
  let dirty = false;
  let saving = false;

  const cleanup = () => setNavigationGuard(null);
  const markDirty = () => { dirty = true; };
  const requestLeave = (proceed) => {
    if (!dirty || saving) {
      cleanup();
      proceed();
      return;
    }
    openConfirm({
      title: "放棄專案規劃修改？",
      message: "尚未儲存的階段、日期與依賴關係不會寫入正式資料。",
      confirmLabel: "放棄並離開",
      danger: true,
      onConfirm: () => {
        dirty = false;
        cleanup();
        proceed();
      },
    });
  };
  setNavigationGuard(requestLeave);

  const paint = () => {
    setHTML(root, projectEditorMarkup({ assignment, structure, draft }));
    bind();
  };

  const updateValue = (element) => {
    const list = element.dataset.kind === "stage" ? draft.stages : draft.tasks;
    const item = list.find((candidate) => candidate.id === element.dataset.id);
    if (!item) return;
    item[element.dataset.field] = element.type === "number"
      ? (element.value === "" ? "" : Number(element.value))
      : element.value;
    if (element.dataset.field === "dueDate") {
      const time = root.querySelector(`[data-kind="task"][data-id="${item.id}"][data-field="dueTime"]`);
      if (time) {
        time.disabled = !element.value;
        if (!element.value) {
          time.value = "";
          item.dueTime = "";
        }
      }
    }
    markDirty();
  };

  const bind = () => {
    qs("[data-project-cancel]", root)?.addEventListener("click", () => requestLeave(() => back(`/assignments/${assignmentId}`)));
    root.querySelectorAll("[data-project-field]").forEach((input) => input.addEventListener("input", () => updateValue(input)));
    root.querySelectorAll("[data-project-dependency]").forEach((input) => input.addEventListener("change", () => {
      const list = input.dataset.projectDependency === "stage" ? draft.stages : draft.tasks;
      const item = list.find((candidate) => candidate.id === input.dataset.ownerId);
      if (!item) return;
      const selected = new Set(item.dependencyIds);
      if (input.checked) selected.add(input.value);
      else selected.delete(input.value);
      item.dependencyIds = [...selected];
      markDirty();
    }));
    qs("[data-project-add-stage]", root)?.addEventListener("click", () => {
      draft.stages.push({ id: uuid(), title: "新階段", status: "not-started", dueDate: "", estimatedMinutes: "", dependencyIds: [], sortOrder: draft.stages.length });
      markDirty();
      paint();
      root.querySelector(`[data-project-stage="${draft.stages.at(-1).id}"] input`)?.select();
    });
    qs("[data-project-add-task]", root)?.addEventListener("click", () => {
      draft.tasks.push({ id: uuid(), title: "新子任務", completed: false, stageId: draft.stages[0]?.id ?? "", scheduledDate: "", dueDate: "", dueTime: "", estimatedMinutes: "", actualMinutes: "", assignee: "", dependencyIds: [], sortOrder: draft.tasks.length });
      markDirty();
      paint();
      root.querySelector(`[data-project-task="${draft.tasks.at(-1).id}"] input`)?.select();
    });
    root.querySelectorAll("[data-project-remove-stage]").forEach((button) => button.addEventListener("click", () => {
      const id = button.dataset.projectRemoveStage;
      openConfirm({
        title: "移除這個專案階段？",
        message: "階段內的子任務會保留並改為未分階段；儲存前仍可取消整次修改。",
        confirmLabel: "移除階段",
        danger: true,
        onConfirm: () => {
          draft.stages = draft.stages.filter((stage) => stage.id !== id)
            .map((stage, index) => ({ ...stage, sortOrder: index, dependencyIds: stage.dependencyIds.filter((value) => value !== id) }));
          draft.tasks = draft.tasks.map((task) => ({ ...task, stageId: task.stageId === id ? "" : task.stageId }));
          markDirty();
          paint();
        },
      });
    }));
    root.querySelectorAll("[data-project-remove-task]").forEach((button) => button.addEventListener("click", () => {
      const id = button.dataset.projectRemoveTask;
      draft.tasks = draft.tasks.filter((task) => task.id !== id)
        .map((task, index) => ({ ...task, sortOrder: index, dependencyIds: task.dependencyIds.filter((value) => value !== id) }));
      markDirty();
      paint();
    }));
    qs("[data-project-save]", root)?.addEventListener("click", async (event) => {
      if (saving) return;
      const errorOutput = qs("[data-project-error]", root);
      const button = event.currentTarget;
      saving = true;
      button.disabled = true;
      button.textContent = "儲存中";
      const operation = await runOperation({
        key: `project:save:${assignmentId}`,
        label: "儲存專案規劃",
        location: `作業 → ${assignment.title} → 專案規劃`,
        blockedAction: "儲存專案階段與子任務",
        recommendation: "目前輸入仍保留；請檢查空白名稱或前置關係後重試。",
        execute: () => saveProjectStructure(repository, {
          projectThing: structure.projectThing,
          stages: draft.stages,
          tasks: draft.tasks,
        }, { replaceMissing: true }),
      });
      saving = false;
      if (operation.ok && operation.value?.ok) {
        dirty = false;
        cleanup();
        navigate(`/assignments/${assignmentId}`, { replace: true, bypassGuard: true });
        return;
      }
      button.disabled = false;
      button.textContent = "儲存";
      const issues = operation.value?.plan?.issues ?? [];
      errorOutput.textContent = issues.length
        ? "前置關係形成循環或指向不存在的項目，請調整後再儲存。"
        : operation.error?.message || operation.value?.reason || "專案規劃未儲存。";
      errorOutput.hidden = false;
      errorOutput.focus();
    });
  };

  paint();
}
