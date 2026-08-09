import { icon } from "../components/icons.js";
import { showToast } from "../components/feedback.js";
import { backHeader } from "../components/ui.js";
import { runOperation, withPendingButton } from "../diagnostics/operations.js";
import { closeSheet, openConfirm, openSheet } from "../modals/sheet.js";
import { flowdayRuntime } from "../platform/runtime.js";
import { createSemesterService } from "../semesters/service.js";
import { formatLocalDate } from "../utils/date.js";
import { html, qs, raw, setHTML, uid } from "../utils/dom.js";

let historyQuery = "";

function runtimeContext() {
  const repository = flowdayRuntime()?.repository;
  return repository
    ? { repository, service: createSemesterService(repository) }
    : null;
}

function dateRange(semester) {
  if (!semester?.start_date || !semester?.end_date) return "日期尚未完整設定";
  return `${formatLocalDate(semester.start_date, { year: "numeric" })}－${formatLocalDate(semester.end_date, { year: "numeric" })}`;
}

function semesterLifecycleStatus(semester) {
  if (semester?.status) return semester.status;
  if (semester?.is_active) return "current";
  return semester?.archived_at ? "archived" : "draft";
}

function semesterRow(semester) {
  const status = semesterLifecycleStatus(semester);
  const current = status === "current";
  const archived = status === "archived";
  const statusLabel = current ? "目前學期" : archived ? "已封存" : "草稿";
  const badgeLabel = current ? "使用中" : archived ? "已封存" : "尚未啟用";
  const spoken = [
    semester.name,
    statusLabel,
    dateRange(semester),
    `${semester.courseCount} 門課程`,
    `${semester.scheduleRuleCount} 條固定課表`,
  ].join("，");
  return raw(html`
    <article class="semester-card${current ? " is-current" : ""}" aria-label="${spoken}">
      <div class="semester-card-main">
        <div class="semester-card-heading">
          <div>
            <span class="semester-status-label">${statusLabel}</span>
            <h3>${semester.name}</h3>
          </div>
          <span class="status-badge${current ? " is-progress" : ""}">${badgeLabel}</span>
        </div>
        <p>${dateRange(semester)}</p>
        <small>${semester.courseCount} 門課程・${semester.scheduleRuleCount} 條固定課表</small>
      </div>
      <div class="semester-card-actions" aria-label="${semester.name} 操作">
        ${current ? "" : raw(html`
          <button type="button" data-semester-current="${semester.id}" aria-label="將 ${semester.name} ${archived ? "恢復為" : "設為"}目前學期">設為目前</button>
        `)}
        <button type="button" data-semester-copy="${semester.id}" aria-label="複製 ${semester.name} 的課程與固定課表">複製課程</button>
        <button type="button" data-semester-edit="${semester.id}" aria-label="編輯 ${semester.name}">編輯</button>
        ${archived ? "" : raw(html`
          <button class="danger-text" type="button" data-semester-archive="${semester.id}" aria-label="封存 ${semester.name}">封存</button>
        `)}
      </div>
    </article>
  `);
}

function inactiveSemesterEmpty(status, query = "") {
  const draft = status === "draft";
  const noun = draft ? "草稿" : "已封存學期";
  return html`
    <div class="agenda-inline-empty semester-empty">
      <span class="agenda-inline-empty-icon">${raw(icon("calendar"))}</span>
      <span>
        <strong>${query ? `找不到符合「${query}」的${noun}` : draft ? "目前沒有學期草稿" : "還沒有已封存學期"}</strong>
        <small>${query
          ? "可以改用學期名稱、課程或老師搜尋。"
          : draft
            ? "建立或複製的新學期會先安全保留在這裡。"
            : "封存只會改變學期狀態，課程與歷史資料都會保留。"}</small>
      </span>
    </div>
  `;
}

export function semesterManagementMarkup({
  current,
  drafts = [],
  archived = [],
  query = "",
  unavailable = false,
}) {
  return html`
    <div class="page semester-page">
      ${backHeader("學期管理", "/more", unavailable ? "" : raw(html`
          <button class="icon-button" type="button" data-semester-new aria-label="建立新學期">
            ${raw(icon("plus"))}
          </button>
        `))}

      <section class="page-intro compact-page-intro">
        <span class="eyebrow">課程與固定課表</span>
        <h1>每個學期各自整理</h1>
        <p>目前學期供首頁、作業與課表使用；封存後仍可搜尋及恢復，不會刪除歷史資料。</p>
      </section>

      ${unavailable ? raw(html`
        <div class="agenda-inline-empty semester-empty">
          <span class="agenda-inline-empty-icon">${raw(icon("info"))}</span>
          <span><strong>本機資料尚未準備完成</strong><small>資料不會遺失，請返回後重新進入學期管理。</small></span>
        </div>
      `) : raw(html`
        <section class="page-section" aria-labelledby="current-semester-heading">
          <div class="section-heading">
            <div><h2 id="current-semester-heading">目前學期</h2><span class="section-count">${current ? "1 個" : "未設定"}</span></div>
          </div>
          ${current ? semesterRow(current) : raw(html`
            <div class="agenda-inline-empty semester-empty">
              <span class="agenda-inline-empty-icon">${raw(icon("calendar"))}</span>
              <span><strong>尚未設定目前學期</strong><small>先建立新學期，或從草稿／已封存學期選擇一個。</small></span>
              <button class="text-button" type="button" data-semester-new>建立</button>
            </div>
          `)}
        </section>

        <section class="page-section" aria-labelledby="semester-history-search-heading">
          <div class="section-heading">
            <div><h2 id="semester-history-search-heading">搜尋草稿與封存紀錄</h2><span class="section-count" data-semester-history-count>${drafts.length + archived.length} 個</span></div>
          </div>
          <p class="section-note">搜尋會同時涵蓋尚未啟用的草稿與已封存學期，兩種狀態分開顯示。</p>
          <label class="semester-search-control">
            <span aria-hidden="true">${raw(icon("search"))}</span>
            <span class="sr-only">搜尋草稿、已封存學期、課程或老師</span>
            <input type="search" value="${query}" maxlength="80" placeholder="搜尋草稿、封存學期、課程或老師" autocomplete="off" data-semester-search>
            <button type="button" data-semester-search-clear aria-label="清除歷史搜尋" ${query ? "" : "hidden"}>清除</button>
          </label>
        </section>

        <section class="page-section" aria-labelledby="semester-drafts-heading">
          <div class="section-heading">
            <div><h2 id="semester-drafts-heading">草稿</h2><span class="section-count" data-semester-draft-count>${drafts.length} 個</span></div>
          </div>
          <p class="section-note">草稿尚未供首頁、作業與課表使用，可先確認內容再設為目前學期。</p>
          <div class="semester-history-results" data-semester-draft-results>
            ${drafts.length ? drafts.map((semester) => semesterRow(semester)) : raw(inactiveSemesterEmpty("draft", query))}
          </div>
        </section>

        <section class="page-section" aria-labelledby="semester-archived-heading">
          <div class="section-heading">
            <div><h2 id="semester-archived-heading">已封存</h2><span class="section-count" data-semester-archived-count>${archived.length} 個</span></div>
          </div>
          <p class="section-note">封存不會刪除課程、課表或歷史資料，之後仍可恢復為目前學期。</p>
          <div class="semester-history-results" data-semester-archived-results>
            ${archived.length ? archived.map((semester) => semesterRow(semester)) : raw(inactiveSemesterEmpty("archived", query))}
          </div>
        </section>
      `)}
    </div>
  `;
}

function semesterFormBody(semester = null) {
  return html`
    <form class="semester-form" data-semester-form>
      <label>學期名稱
        <input name="name" value="${semester?.name ?? ""}" maxlength="120" autocomplete="off" placeholder="例如：116-1" required autofocus>
      </label>
      <div class="semester-form-grid">
        <label>學年度
          <input name="academicYear" value="${semester?.academic_year ?? ""}" maxlength="32" inputmode="numeric" placeholder="116">
        </label>
        <label>學期
          <select name="term">
            <option value="">未指定</option>
            <option value="1" ${semester?.term === "1" ? "selected" : ""}>第一學期</option>
            <option value="2" ${semester?.term === "2" ? "selected" : ""}>第二學期</option>
            <option value="summer" ${semester?.term === "summer" ? "selected" : ""}>暑期</option>
          </select>
        </label>
      </div>
      <label>開始日期<input name="startDate" type="date" value="${semester?.start_date ?? ""}" required></label>
      <label>結束日期<input name="endDate" type="date" value="${semester?.end_date ?? ""}" required></label>
      <p class="section-note">新學期會先建立為草稿；確認內容後，再從列表設為目前學期。</p>
      <p class="form-error" role="alert" data-semester-form-error></p>
    </form>
  `;
}

function openSemesterEditor({ service, semester = null, onSaved }) {
  let dirty = false;
  const operationId = uid(semester ? "semester-edit" : "semester-create");
  const requestClose = () => {
    if (!dirty) return closeSheet();
    openConfirm({
      title: "放棄學期修改？",
      message: "尚未儲存的學期內容不會寫入正式資料。",
      confirmLabel: "放棄修改",
      danger: true,
      onConfirm: () => closeSheet(),
    });
  };
  const sheet = openSheet({
    title: semester ? "編輯學期" : "建立新學期",
    className: "semester-editor-sheet",
    onRequestClose: requestClose,
    body: semesterFormBody(semester),
    footer: html`
      <button class="button secondary" type="button" data-semester-cancel>取消</button>
      <button class="button primary" type="button" data-semester-save>儲存</button>
    `,
  });
  const form = qs("[data-semester-form]", sheet);
  const error = qs("[data-semester-form-error]", sheet);
  form.addEventListener("input", () => { dirty = true; });
  qs("[data-semester-cancel]", sheet.parentElement).addEventListener("click", requestClose);
  qs("[data-semester-save]", sheet.parentElement).addEventListener("click", (event) => {
    const button = event.currentTarget;
    withPendingButton(button, "儲存中…", async () => {
      if (!form.reportValidity()) return;
      error.textContent = "";
      const values = new FormData(form);
      const payload = {
        ...(semester ?? {}),
        name: values.get("name"),
        academic_year: values.get("academicYear") || null,
        term: values.get("term") || null,
        start_date: values.get("startDate"),
        end_date: values.get("endDate"),
        is_active: semester?.is_active ?? false,
        archived_at: semester?.archived_at ?? null,
      };
      const result = await runOperation({
        key: `semester:save:${semester?.id ?? operationId}`,
        label: semester ? "儲存學期" : "建立學期",
        location: "更多 → 學期管理",
        blockedAction: semester ? "儲存學期修改" : "建立新學期",
        reason: "學期資料目前無法寫入這台裝置",
        recommendation: "輸入內容仍保留在畫面上，請檢查日期後再試一次。",
        retry: () => service.saveSemester(payload, { operationId }),
        execute: () => service.saveSemester(payload, { operationId }),
      });
      if (!result.ok || !result.value?.ok) {
        error.textContent = result.error?.message || "學期尚未儲存，請重新確認欄位。";
        return;
      }
      dirty = false;
      closeSheet(() => {
        showToast(semester ? "學期已更新" : "新學期草稿已建立");
        onSaved?.();
      });
    });
  });
}

function copyFormBody(source) {
  return html`
    <form class="semester-form" data-semester-copy-form>
      <div class="semester-copy-source">
        <span>來源學期</span><strong>${source.name}</strong>
        <small>${source.courseCount} 門課程・${source.scheduleRuleCount} 條固定課表</small>
      </div>
      <label>新學期名稱<input name="name" maxlength="120" placeholder="例如：116-2" required autofocus></label>
      <div class="semester-form-grid">
        <label>學年度<input name="academicYear" maxlength="32" inputmode="numeric"></label>
        <label>學期
          <select name="term"><option value="">未指定</option><option value="1">第一學期</option><option value="2">第二學期</option><option value="summer">暑期</option></select>
        </label>
      </div>
      <label>開始日期<input name="startDate" type="date" required></label>
      <label>結束日期<input name="endDate" type="date" required></label>
      <div class="semester-copy-scope" role="note">
        <strong>只會複製</strong><span>課程基本資料與固定課表</span>
        <strong>不會複製</strong><span>作業、完成狀態與臨時停課／換教室異動</span>
        <p>新學期會以草稿建立，不會立刻取代目前學期。</p>
      </div>
      <div class="semester-copy-preview" data-semester-copy-preview hidden aria-live="polite"></div>
      <p class="form-error" role="alert" data-semester-copy-error></p>
    </form>
  `;
}

function openSemesterCopy({ service, source, onCopied }) {
  const operationId = uid("semester-copy");
  let previewed = false;
  let dirty = false;
  const target = (form) => {
    const values = new FormData(form);
    return {
      name: values.get("name"),
      academic_year: values.get("academicYear") || null,
      term: values.get("term") || null,
      start_date: values.get("startDate"),
      end_date: values.get("endDate"),
      is_active: false,
      archived_at: null,
    };
  };
  const requestClose = () => {
    if (!dirty) return closeSheet();
    openConfirm({
      title: "放棄複製設定？",
      message: "尚未建立草稿，來源學期不會受到影響。",
      confirmLabel: "放棄",
      danger: true,
      onConfirm: () => closeSheet(),
    });
  };
  const sheet = openSheet({
    title: "複製上學期課程",
    className: "semester-copy-sheet",
    onRequestClose: requestClose,
    body: copyFormBody(source),
    footer: html`
      <button class="button secondary" type="button" data-semester-copy-cancel>取消</button>
      <button class="button primary" type="button" data-semester-copy-submit>預覽複製內容</button>
    `,
  });
  const form = qs("[data-semester-copy-form]", sheet);
  const error = qs("[data-semester-copy-error]", sheet);
  const preview = qs("[data-semester-copy-preview]", sheet);
  const submit = qs("[data-semester-copy-submit]", sheet.parentElement);
  form.addEventListener("input", () => {
    dirty = true;
    previewed = false;
    preview.hidden = true;
    submit.textContent = "預覽複製內容";
  });
  qs("[data-semester-copy-cancel]", sheet.parentElement).addEventListener("click", requestClose);
  submit.addEventListener("click", async () => {
    if (submit.disabled) return;
    submit.disabled = true;
    submit.setAttribute("aria-busy", "true");
    submit.textContent = previewed ? "建立中…" : "整理中…";
    let completed = false;
    try {
    if (!form.reportValidity()) return;
    error.textContent = "";
    if (!previewed) {
      try {
        const plan = service.previewCopy({
          sourceSemesterId: source.id,
          targetSemester: target(form),
          operationId,
        });
        setHTML(preview, html`
          <strong>準備建立 1 個學期草稿</strong>
          <span>${plan.copiedCourseCount} 門課程・${plan.copiedScheduleRuleCount} 條固定課表</span>
          <small>已排除作業、完成狀態與臨時異動。</small>
        `);
        preview.hidden = false;
        previewed = true;
        submit.textContent = "建立學期草稿";
      } catch (previewError) {
        error.textContent = previewError?.message || "無法預覽複製內容，請檢查日期。";
      }
      return;
    }
    const result = await runOperation({
      key: `semester:copy:${operationId}`,
      label: "複製上學期課程",
      location: "更多 → 學期管理 → 複製課程",
      blockedAction: "建立新學期草稿",
      reason: "課程與固定課表目前無法完整複製",
      recommendation: "來源學期沒有被修改；請保留畫面後再試一次。",
      retry: () => service.copySemester({ sourceSemesterId: source.id, targetSemester: target(form), operationId }),
      execute: () => service.copySemester({ sourceSemesterId: source.id, targetSemester: target(form), operationId }),
    });
    if (!result.ok || !result.value?.ok) {
      error.textContent = result.error?.message || "學期草稿尚未建立。";
      return;
    }
    dirty = false;
    closeSheet(() => {
      showToast("已建立學期草稿，作業與臨時異動未複製");
      onCopied?.();
    });
    completed = true;
    } finally {
      if (!completed) {
        submit.disabled = false;
        submit.removeAttribute("aria-busy");
        submit.textContent = previewed ? "建立學期草稿" : "預覽複製內容";
      }
    }
  });
}

export function renderSemesters(root) {
  const context = runtimeContext();
  const paint = () => {
    if (!context) {
      setHTML(root, semesterManagementMarkup({
        current: null,
        drafts: [],
        archived: [],
        query: "",
        unavailable: true,
      }));
      return;
    }
    const all = context.service.list({ includeDraft: true, includeArchived: true });
    const selectedCurrent = context.service.current();
    const current = all.find((semester) => semester.id === selectedCurrent?.id) ?? null;
    const history = context.service.searchHistory(historyQuery);
    const drafts = history.filter((semester) => semester.status === "draft");
    const archived = history.filter((semester) => semester.status === "archived");
    setHTML(root, semesterManagementMarkup({
      current,
      drafts,
      archived,
      query: historyQuery,
    }));
    bind(all);
  };

  const operate = async ({ key, label, blockedAction, recommendation, execute }) => runOperation({
    key,
    label,
    location: "更多 → 學期管理",
    blockedAction,
    recommendation,
    execute,
  });

  const bind = (all) => {
    root.querySelectorAll("[data-semester-new]").forEach((button) => button.addEventListener("click", () => {
      openSemesterEditor({ service: context.service, onSaved: paint });
    }));
    const search = qs("[data-semester-search]", root);
    const renderSearchResults = () => {
      const history = context.service.searchHistory(historyQuery);
      const drafts = history.filter((semester) => semester.status === "draft");
      const archived = history.filter((semester) => semester.status === "archived");
      const draftResults = qs("[data-semester-draft-results]", root);
      const archivedResults = qs("[data-semester-archived-results]", root);
      setHTML(draftResults, drafts.length
        ? html`${drafts.map((semester) => semesterRow(semester))}`
        : inactiveSemesterEmpty("draft", historyQuery));
      setHTML(archivedResults, archived.length
        ? html`${archived.map((semester) => semesterRow(semester))}`
        : inactiveSemesterEmpty("archived", historyQuery));
      const clear = qs("[data-semester-search-clear]", root);
      clear.hidden = !historyQuery;
      qs("[data-semester-history-count]", root).textContent = `${drafts.length + archived.length} 個`;
      qs("[data-semester-draft-count]", root).textContent = `${drafts.length} 個`;
      qs("[data-semester-archived-count]", root).textContent = `${archived.length} 個`;
      bindRows(drafts, draftResults);
      bindRows(archived, archivedResults);
    };
    search?.addEventListener("input", () => {
      historyQuery = search.value.trim();
      renderSearchResults();
    });
    qs("[data-semester-search-clear]", root)?.addEventListener("click", () => {
      historyQuery = "";
      search.value = "";
      search.focus({ preventScroll: true });
      renderSearchResults();
    });

    const bindRows = (semesters, scope = root) => {
      scope.querySelectorAll("[data-semester-edit]").forEach((button) => button.addEventListener("click", () => {
        const semester = all.find((row) => row.id === button.dataset.semesterEdit);
        if (semester) openSemesterEditor({ service: context.service, semester, onSaved: paint });
      }));
      scope.querySelectorAll("[data-semester-copy]").forEach((button) => button.addEventListener("click", () => {
        const source = all.find((row) => row.id === button.dataset.semesterCopy)
          ?? semesters.find((row) => row.id === button.dataset.semesterCopy);
        if (source) openSemesterCopy({ service: context.service, source, onCopied: paint });
      }));
      scope.querySelectorAll("[data-semester-current]").forEach((button) => button.addEventListener("click", () => {
        const semester = all.find((row) => row.id === button.dataset.semesterCurrent);
        if (!semester) return;
        openConfirm({
          title: `將「${semester.name}」設為目前學期？`,
          message: "原本的目前學期會安全封存；首頁、作業與課表將改用這個學期。",
          confirmLabel: "設為目前學期",
          onConfirm: async () => {
            const operationId = uid("semester-current");
            const result = await operate({
              key: `semester:set-current:${semester.id}:${operationId}`,
              label: "切換目前學期",
              blockedAction: "切換目前學期",
              recommendation: "原本學期狀態仍保留，請稍後重試。",
              execute: () => context.service.setCurrent(semester.id, { operationId }),
            });
            if (result.ok && result.value?.ok) {
              showToast(`目前學期已切換為 ${semester.name}`);
              paint();
            }
          },
        });
      }));
      scope.querySelectorAll("[data-semester-archive]").forEach((button) => button.addEventListener("click", () => {
        const semester = all.find((row) => row.id === button.dataset.semesterArchive);
        if (!semester) return;
        openConfirm({
          title: `封存「${semester.name}」？`,
          message: "課程、固定課表與歷史資料都會保留；封存後可再恢復為目前學期。",
          confirmLabel: "封存學期",
          danger: true,
          onConfirm: async () => {
            const operationId = uid("semester-archive");
            const result = await operate({
              key: `semester:archive:${semester.id}:${operationId}`,
              label: "封存學期",
              blockedAction: "封存學期",
              recommendation: "學期資料沒有被刪除，請稍後重試。",
              execute: () => context.service.archiveSemester(semester.id, { operationId }),
            });
            if (result.ok && result.value?.ok) {
              showToast(`${semester.name} 已封存`);
              paint();
            }
          },
        });
      }));
    };
    bindRows(all);
  };

  paint();
}
