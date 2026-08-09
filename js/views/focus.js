import { showToast } from "../components/feedback.js";
import { icon } from "../components/icons.js";
import { executeTransactionPlan } from "../data/transaction-plans.js";
import { runOperation, withPendingButton } from "../diagnostics/operations.js";
import { buildFocusSessionPlan } from "../focus/session-plan.js";
import { FocusTimer, formatFocusTime } from "../focus/timer.js";
import { flowdayRuntime } from "../platform/runtime.js";
import { html, qs, raw, setHTML } from "../utils/dom.js";
import { openConfirm } from "../modals/sheet.js";

function backHeader() {
  return raw(html`
    <header class="page-header back-header">
      <button class="icon-button" type="button" data-action="back" data-fallback="/more" aria-label="返回更多">
        ${raw(icon("back"))}
      </button>
      <h1>專注計時</h1>
      <span aria-hidden="true"></span>
    </header>
  `);
}

function activeAssignments(repository) {
  return repository.list("things")
    .filter((thing) => thing.type === "assignment" && thing.status !== "completed" && !thing.deleted_at)
    .sort((left, right) => {
      const leftDate = left.due_date || "9999-12-31";
      const rightDate = right.due_date || "9999-12-31";
      return leftDate.localeCompare(rightDate) || left.title.localeCompare(right.title, "zh-Hant");
    });
}

function taskBlocks(repository, thingId) {
  return repository.list("item_blocks")
    .filter((block) => block.thing_id === thingId && block.block_type === "task" && !block.completed)
    .sort((left, right) => (left.sort_order ?? 0) - (right.sort_order ?? 0));
}

function setupMarkup(assignments, selectedThingId, tasks, selectedBlockId) {
  if (!assignments.length) {
    return html`
      ${backHeader()}
      <section class="focus-empty card">
        <h2>目前沒有可專注的作業</h2>
        <p>先建立一份作業，再回來記錄實際投入時間。</p>
        <a class="button primary" href="#/assignments">查看作業</a>
      </section>
    `;
  }
  return html`
    ${backHeader()}
    <section class="focus-setup" aria-labelledby="focus-target-heading">
      <div class="section-heading">
        <h2 id="focus-target-heading">選擇專注目標</h2>
      </div>
      <div class="focus-target-list" role="radiogroup" aria-label="作業">
        ${assignments.slice(0, 8).map((thing) => raw(html`
          <button
            class="focus-target ${thing.id === selectedThingId ? "is-selected" : ""}"
            type="button"
            role="radio"
            aria-checked="${String(thing.id === selectedThingId)}"
            data-focus-thing="${thing.id}"
          >
            <strong>${thing.title}</strong>
            <small>${thing.due_date ? `截止 ${thing.due_date}` : "未設定截止"}</small>
          </button>
        `))}
      </div>
      ${tasks.length ? raw(html`
        <div class="section-heading focus-task-heading">
          <h2>關聯步驟（選填）</h2>
        </div>
        <div class="focus-task-list" role="radiogroup" aria-label="製作步驟">
          <button
            class="focus-task ${selectedBlockId ? "" : "is-selected"}"
            type="button"
            role="radio"
            aria-checked="${String(!selectedBlockId)}"
            data-focus-block=""
          >整份作業</button>
          ${tasks.map((task) => raw(html`
            <button
              class="focus-task ${task.id === selectedBlockId ? "is-selected" : ""}"
              type="button"
              role="radio"
              aria-checked="${String(task.id === selectedBlockId)}"
              data-focus-block="${task.id}"
            >${task.content}</button>
          `))}
        </div>
      `) : ""}
    </section>
    <section class="focus-presets" aria-labelledby="focus-duration-heading">
      <div class="section-heading">
        <h2 id="focus-duration-heading">選擇時間</h2>
      </div>
      <div class="focus-preset-grid">
        <button class="focus-preset card" type="button" data-focus-start="25">
          <strong>25 分鐘</strong><small>短時間推進</small>
        </button>
        <button class="focus-preset card" type="button" data-focus-start="50">
          <strong>50 分鐘</strong><small>完整專注時段</small>
        </button>
        <button class="focus-preset card" type="button" data-focus-countup>
          <strong>正向計時</strong><small>不設定結束時間</small>
        </button>
        <label class="focus-custom card">
          <span>自訂分鐘</span>
          <span><input data-focus-custom type="number" min="1" max="1440" value="30" inputmode="numeric" /> 分鐘</span>
          <button class="text-button" type="button" data-focus-start-custom>開始</button>
        </label>
      </div>
    </section>
  `;
}

function activeMarkup(snapshot, thing, block) {
  const seconds = snapshot.mode === "countdown"
    ? snapshot.remainingSeconds
    : snapshot.elapsedSeconds;
  const progress = snapshot.mode === "countdown" && snapshot.durationSeconds
    ? Math.min(100, Math.max(0, (snapshot.elapsedSeconds / snapshot.durationSeconds) * 100))
    : 0;
  return html`
    ${backHeader()}
    <section class="focus-active" aria-labelledby="focus-active-title">
      <p class="eyebrow">${snapshot.mode === "countdown" ? "倒數專注" : "正向計時"}</p>
      <h2 id="focus-active-title">${thing?.title ?? "專注時段"}</h2>
      ${block ? raw(html`<p class="focus-active-task">${block.content}</p>`) : ""}
      <div
        class="focus-clock"
        data-focus-clock
        role="timer"
        aria-live="off"
        aria-label="${snapshot.mode === "countdown" ? "剩餘" : "已經過"} ${formatFocusTime(seconds)}"
      >${formatFocusTime(seconds)}</div>
      ${snapshot.mode === "countdown" ? raw(html`
        <div class="progress focus-progress" aria-label="專注進度 ${Math.round(progress)}%">
          <span data-focus-progress style="--progress: ${progress}%"></span>
        </div>
      `) : ""}
      <p class="focus-state" data-focus-state>${snapshot.finished ? "時間到，可以結束並記錄。" : snapshot.status === "paused" ? "已暫停" : "專注中"}</p>
      <div class="focus-controls">
        <button class="button secondary" type="button" data-focus-toggle>
          ${snapshot.status === "paused" ? "繼續" : "暫停"}
        </button>
        <button class="button primary" type="button" data-focus-finish>結束並記錄</button>
      </div>
      <button class="text-button focus-discard" type="button" data-focus-discard>放棄這次計時</button>
    </section>
  `;
}

function completionPlan(runtime, result) {
  const repository = runtime.repository;
  const thing = repository.get("things", result.thingId);
  const detail = repository.list("assignment_details")
    .find((row) => row.thing_id === result.thingId) ?? null;
  const block = result.itemBlockId
    ? repository.get("item_blocks", result.itemBlockId)
    : null;
  return buildFocusSessionPlan({
    thing,
    assignmentDetail: detail,
    itemBlock: block,
    result,
    accountId: runtime.accountId,
  });
}

export function renderFocus(root) {
  const runtime = flowdayRuntime();
  if (!runtime?.repository || !runtime.accountId) {
    setHTML(root, html`
      <div class="page focus-page">
        ${backHeader()}
        <section class="focus-empty card"><h2>本機資料尚未準備完成</h2><p>返回上一頁後稍後再試。</p></section>
      </div>
    `);
    return null;
  }
  const timer = new FocusTimer({ accountId: runtime.accountId });
  let selectedThingId = activeAssignments(runtime.repository)[0]?.id ?? "";
  let selectedBlockId = "";
  let intervalId = null;

  const stopTicker = () => {
    if (intervalId) window.clearInterval(intervalId);
    intervalId = null;
  };

  const bindActive = () => {
    const toggle = qs("[data-focus-toggle]", root);
    toggle?.addEventListener("click", () => {
      const snapshot = timer.snapshot();
      if (snapshot.status === "paused") timer.resume();
      else timer.pause();
      paint();
    });
    qs("[data-focus-finish]", root)?.addEventListener("click", (event) => {
      const button = event.currentTarget;
      openConfirm({
        title: "結束這次專注？",
        message: "實際投入時間會加入這份作業；資料寫入成功後才會清除計時。",
        confirmLabel: "結束並記錄",
        onConfirm: () => withPendingButton(button, "記錄中…", async () => {
          const result = timer.completionResult();
          if (!result) return paint();
          const plan = completionPlan(runtime, result);
          if (plan.status !== "ready") {
            showToast("這個事項目前不支援寫入專注時間，計時仍保留。");
            return;
          }
          const operation = await runOperation({
            key: `focus:complete:${result.thingId}`,
            label: "記錄專注時間",
            location: "專注計時",
            blockedAction: "保存實際投入時間",
            recommendation: "計時仍保留，可稍後安全重試。",
            routeSensitive: false,
            execute: () => executeTransactionPlan(runtime.repository, plan),
          });
          if (!operation.ok) return;
          timer.discard();
          showToast(`已記錄 ${result.actualMinutes} 分鐘`);
          paint();
        }),
      });
    });
    qs("[data-focus-discard]", root)?.addEventListener("click", () => {
      openConfirm({
        title: "放棄這次計時？",
        message: "這次時間不會寫入作業，原本作業資料不受影響。",
        confirmLabel: "放棄計時",
        danger: true,
        onConfirm: () => {
          timer.discard();
          paint();
        },
      });
    });
  };

  const updateClock = () => {
    if (window.location.hash !== "#/focus") {
      stopTicker();
      return;
    }
    const snapshot = timer.snapshot();
    const clock = qs("[data-focus-clock]", root);
    if (!snapshot.active || !clock) return;
    const seconds = snapshot.mode === "countdown"
      ? snapshot.remainingSeconds
      : snapshot.elapsedSeconds;
    clock.textContent = formatFocusTime(seconds);
    clock.setAttribute(
      "aria-label",
      `${snapshot.mode === "countdown" ? "剩餘" : "已經過"} ${formatFocusTime(seconds)}`,
    );
    const progress = qs("[data-focus-progress]", root);
    if (progress && snapshot.durationSeconds) {
      progress.style.setProperty(
        "--progress",
        `${Math.min(100, (snapshot.elapsedSeconds / snapshot.durationSeconds) * 100)}%`,
      );
    }
    const state = qs("[data-focus-state]", root);
    if (state) state.textContent = snapshot.finished
      ? "時間到，可以結束並記錄。"
      : snapshot.status === "paused" ? "已暫停" : "專注中";
  };

  const start = (mode, durationMinutes = 0) => {
    timer.start({
      thingId: selectedThingId,
      itemBlockId: selectedBlockId || null,
      mode,
      durationMinutes,
    });
    paint();
  };

  const bindSetup = () => {
    root.querySelectorAll("[data-focus-thing]").forEach((button) => {
      button.addEventListener("click", () => {
        selectedThingId = button.dataset.focusThing;
        selectedBlockId = "";
        paint();
      });
    });
    root.querySelectorAll("[data-focus-block]").forEach((button) => {
      button.addEventListener("click", () => {
        selectedBlockId = button.dataset.focusBlock;
        root.querySelectorAll("[data-focus-block]").forEach((item) => {
          const active = item.dataset.focusBlock === selectedBlockId;
          item.classList.toggle("is-selected", active);
          item.setAttribute("aria-checked", String(active));
        });
      });
    });
    root.querySelectorAll("[data-focus-start]").forEach((button) => {
      button.addEventListener("click", () => start("countdown", Number(button.dataset.focusStart)));
    });
    qs("[data-focus-countup]", root)?.addEventListener("click", () => start("countup"));
    qs("[data-focus-start-custom]", root)?.addEventListener("click", () => {
      const minutes = Math.min(1440, Math.max(1, Number(qs("[data-focus-custom]", root)?.value) || 0));
      start("countdown", minutes);
    });
  };

  function paint() {
    stopTicker();
    const snapshot = timer.snapshot();
    if (snapshot.active) {
      const thing = runtime.repository.get("things", snapshot.thingId, { includeDeleted: true });
      if (!thing || thing.deleted_at) {
        timer.discard();
        showToast("原本關聯的作業已不存在，計時已安全停止。");
        return paint();
      }
      const block = snapshot.itemBlockId
        ? runtime.repository.get("item_blocks", snapshot.itemBlockId)
        : null;
      setHTML(root, html`<div class="page focus-page">${activeMarkup(snapshot, thing, block)}</div>`);
      bindActive();
      intervalId = window.setInterval(updateClock, 1000);
      return;
    }
    const assignments = activeAssignments(runtime.repository);
    if (selectedThingId && !assignments.some((thing) => thing.id === selectedThingId)) {
      selectedThingId = assignments[0]?.id ?? "";
    }
    const tasks = selectedThingId ? taskBlocks(runtime.repository, selectedThingId) : [];
    setHTML(root, html`
      <div class="page focus-page">
        ${setupMarkup(assignments, selectedThingId, tasks, selectedBlockId)}
      </div>
    `);
    bindSetup();
  }

  paint();
  return stopTicker;
}
