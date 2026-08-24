import { icon } from "../components/icons.js";
import { backHeader, missingEntityPage } from "../components/ui.js";
import { CLASS_PERIODS } from "../courses/class-periods.js";
import { createCourseScheduleService } from "../courses/schedule-service.js";
import { runOperation } from "../diagnostics/operations.js";
import { openCourseScheduleImport } from "../modals/course-schedule-import.js";
import { openCourseForm } from "../modals/course-form.js";
import { openConfirm } from "../modals/sheet.js";
import { flowdayRuntime } from "../platform/runtime.js";
import { setNavigationGuard } from "../router.js";
import { getCourse } from "../state.js";
import { formatLocalDate } from "../utils/date.js";
import { html, qs, raw, setHTML } from "../utils/dom.js";

const WEEKDAYS = Object.freeze(["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"]);
const WEEK_PATTERNS = Object.freeze({
  all: "每週",
  odd: "單週",
  even: "雙週",
  specific: "指定週次",
});
const EXCEPTION_LABELS = Object.freeze({
  cancelled: "停課",
  moved: "補課／改期",
  "room-change": "更換教室",
  online: "改為線上",
});

function repositoryContext() {
  const repository = flowdayRuntime()?.repository;
  return repository ? {
    repository,
    service: createCourseScheduleService(repository),
  } : null;
}

function ruleSummary(rule) {
  const pattern = WEEK_PATTERNS[rule.week_pattern] ?? "每週";
  const weeks = rule.week_pattern === "specific" && rule.week_numbers?.length
    ? `・第 ${rule.week_numbers.join("、")} 週`
    : "";
  return `${WEEKDAYS[rule.weekday] ?? "未設定星期"}・${rule.start_time}－${rule.end_time}・${pattern}${weeks}`;
}

function matchingPeriodNumber(time, boundary) {
  const value = String(time ?? "").slice(0, 5);
  return CLASS_PERIODS.find((period) => period[boundary] === value)?.number ?? null;
}

function periodOptions(selectedNumber, existingTime) {
  const selected = selectedNumber == null ? null : Number(selectedNumber);
  const custom = existingTime && !Number.isInteger(selected);
  return raw(html`
    <option value="" ${!custom && !Number.isInteger(selected) ? raw("selected") : ""}>選擇節次</option>
    ${custom ? raw(html`<option value="custom" selected>保留自訂時間 ${existingTime}</option>`) : ""}
    ${CLASS_PERIODS.map((period) => raw(html`
      <option value="${period.number}" ${period.number === selected ? raw("selected") : ""}>
        第 ${period.number} 節・${period.startTime}－${period.endTime}
      </option>
    `))}
  `);
}

export function courseSchedulePageMarkup(course, rules, exceptions, semesters, editor = { kind: "", id: "" }) {
  const editingRule = editor.kind === "rule"
    ? rules.find((row) => row.id === editor.id) ?? null
    : null;
  const editingException = editor.kind === "exception"
    ? exceptions.find((row) => row.id === editor.id) ?? null
    : null;
  return html`
    <div class="page course-schedule-page">
      ${backHeader("課表設定", `/courses/${course.id}`)}
      <section class="page-intro compact-page-intro">
        <span class="eyebrow">${course.name}</span>
        <h1>上課規則與臨時異動</h1>
        <p>固定課表與指定日期的異動分開保存；停課或換教室不會改壞整學期規則。</p>
        <div class="course-schedule-entry-actions">
          <button class="button secondary" type="button" data-schedule-edit-course>編輯課程資料</button>
          <button class="button secondary course-schedule-import-entry" type="button" data-schedule-import>
            ${raw(icon("upload"))}<span>匯入 CSV／TSV／ICS 課表</span>
          </button>
        </div>
      </section>

      <section class="page-section" aria-labelledby="course-rules-heading">
        <div class="section-heading">
          <div><h2 id="course-rules-heading">上課規則</h2><span class="section-count">${rules.length} 條</span></div>
          <button class="icon-button" type="button" data-schedule-add-rule aria-label="新增上課規則">${raw(icon("plus"))}</button>
        </div>
        ${rules.length ? raw(html`<div class="settings-group schedule-rule-list">
          ${rules.map((rule) => raw(html`
            <article class="schedule-rule-row">
              <button type="button" data-schedule-edit-rule="${rule.id}" aria-label="編輯 ${ruleSummary(rule)}">
                <strong>${WEEKDAYS[rule.weekday] ?? "未設定星期"} ${rule.start_time}</strong>
                <span>${ruleSummary(rule)}</span>
                <small>${rule.location || "未設定教室"}${rule.online_url ? "・含線上連結" : ""}</small>
              </button>
              <button class="icon-button subtle" type="button" data-schedule-delete-rule="${rule.id}" aria-label="刪除這條上課規則">${raw(icon("trash"))}</button>
            </article>
          `))}
        </div>`) : raw(html`
          <div class="agenda-inline-empty">
            <span class="agenda-inline-empty-icon">${raw(icon("calendar"))}</span>
            <span><strong>尚未建立固定課表</strong><small>只會保存你確認的時間，不會自行猜測。</small></span>
          </div>
        `)}
      </section>

      <section class="page-section" aria-labelledby="course-exceptions-heading">
        <div class="section-heading">
          <div><h2 id="course-exceptions-heading">臨時異動</h2><span class="section-count">${exceptions.length} 筆</span></div>
          <button class="icon-button" type="button" data-schedule-add-exception ${rules.length ? "" : "disabled"} aria-label="新增臨時異動">${raw(icon("plus"))}</button>
        </div>
        ${exceptions.length ? raw(html`<div class="settings-group schedule-exception-list">
          ${exceptions.map((item) => {
            const rule = rules.find((row) => row.id === item.schedule_rule_id);
            return raw(html`
              <article class="schedule-rule-row is-exception">
                <button type="button" data-schedule-edit-exception="${item.id}" aria-label="編輯 ${EXCEPTION_LABELS[item.exception_type] ?? "臨時異動"}">
                  <strong>${EXCEPTION_LABELS[item.exception_type] ?? "臨時異動"}</strong>
                  <span>${formatLocalDate(item.occurrence_date)}・${rule ? ruleSummary(rule) : "原規則已不存在"}</span>
                  <small>${item.replacement_date ? `改至 ${formatLocalDate(item.replacement_date)}` : item.replacement_location || item.notes || "只影響這一天"}</small>
                </button>
                <button class="icon-button subtle" type="button" data-schedule-delete-exception="${item.id}" aria-label="刪除這筆臨時異動">${raw(icon("trash"))}</button>
              </article>
            `);
          })}
        </div>`) : raw(html`<p class="section-note">目前沒有臨時異動。</p>`)}
      </section>

      ${editor.kind === "rule" ? ruleEditorMarkup(editingRule, semesters) : ""}
      ${editor.kind === "exception" ? exceptionEditorMarkup(editingException, rules) : ""}
    </div>
  `;
}

function ruleEditorMarkup(rule, semesters) {
  const pattern = rule?.week_pattern ?? "all";
  const startPeriod = matchingPeriodNumber(rule?.start_time, "startTime");
  const endPeriod = matchingPeriodNumber(rule?.end_time, "endTime");
  return raw(html`
    <section class="fullscreen-inline-editor" aria-labelledby="schedule-rule-form-heading">
      <form data-schedule-rule-form>
        <header class="fullscreen-editor-header">
          <button class="text-button" type="button" data-schedule-cancel>取消</button>
          <h2 id="schedule-rule-form-heading">${rule ? "編輯上課規則" : "新增上課規則"}</h2>
          <button class="text-button primary-text" type="submit">儲存</button>
        </header>
        <input type="hidden" name="id" value="${rule?.id ?? ""}">
        <div class="editor-scroll-area">
          <div class="form-section-card">
            <label>星期
              <select name="weekday" required>
                ${WEEKDAYS.map((label, value) => raw(html`<option value="${value}" ${Number(rule?.weekday ?? 1) === value ? "selected" : ""}>${label}</option>`))}
              </select>
            </label>
            <div class="form-time-grid">
              <label>開始節次
                <select name="startPeriod" required>${periodOptions(startPeriod, rule?.start_time)}</select>
                <input name="startTime" type="hidden" value="${rule?.start_time ?? ""}">
              </label>
              <label>結束節次
                <select name="endPeriod" required>${periodOptions(endPeriod, rule?.end_time)}</select>
                <input name="endTime" type="hidden" value="${rule?.end_time ?? ""}">
              </label>
            </div>
            <label>週次規則
              <select name="weekPattern">
                ${Object.entries(WEEK_PATTERNS).map(([value, label]) => raw(html`<option value="${value}" ${pattern === value ? "selected" : ""}>${label}</option>`))}
              </select>
            </label>
            <label>指定週次（以逗號分隔）<input name="weekNumbers" inputmode="numeric" value="${rule?.week_numbers?.join(", ") ?? ""}" placeholder="例如：1, 3, 5"></label>
            <label>學期
              <select name="semesterId">
                <option value="">不指定學期</option>
                ${semesters.map((semester) => raw(html`<option value="${semester.id}" ${rule?.semester_id === semester.id ? "selected" : ""}>${semester.name || `${semester.start_date}－${semester.end_date}`}</option>`))}
              </select>
            </label>
            <div class="form-time-grid">
              <label>開始日期<input name="validFrom" type="date" value="${rule?.valid_from ?? ""}"></label>
              <label>結束日期<input name="validUntil" type="date" value="${rule?.valid_until ?? ""}"></label>
            </div>
            <label>教室<input name="location" value="${rule?.location ?? ""}" maxlength="80" autocomplete="off"></label>
            <label>線上課程連結<input name="onlineUrl" type="url" value="${rule?.online_url ?? ""}" placeholder="https://"></label>
            <p class="form-error" data-schedule-error role="alert"></p>
          </div>
        </div>
      </form>
    </section>
  `);
}

function exceptionEditorMarkup(item, rules) {
  const type = item?.exception_type ?? "cancelled";
  return raw(html`
    <section class="fullscreen-inline-editor" aria-labelledby="schedule-exception-form-heading">
      <form data-schedule-exception-form>
        <header class="fullscreen-editor-header">
          <button class="text-button" type="button" data-schedule-cancel>取消</button>
          <h2 id="schedule-exception-form-heading">${item ? "編輯臨時異動" : "新增臨時異動"}</h2>
          <button class="text-button primary-text" type="submit">儲存</button>
        </header>
        <input type="hidden" name="id" value="${item?.id ?? ""}">
        <div class="editor-scroll-area">
          <div class="form-section-card">
            <label>原上課規則
              <select name="ruleId" required>
                ${rules.map((rule) => raw(html`<option value="${rule.id}" ${item?.schedule_rule_id === rule.id ? "selected" : ""}>${ruleSummary(rule)}</option>`))}
              </select>
            </label>
            <label>原上課日期<input name="occurrenceDate" type="date" value="${item?.occurrence_date ?? ""}" required></label>
            <label>異動類型
              <select name="exceptionType">
                ${Object.entries(EXCEPTION_LABELS).map(([value, label]) => raw(html`<option value="${value}" ${type === value ? "selected" : ""}>${label}</option>`))}
              </select>
            </label>
            <div data-exception-fields="moved" ${type === "moved" ? "" : raw("hidden")}>
              <label>新日期<input name="replacementDate" type="date" value="${item?.replacement_date ?? ""}"></label>
              <div class="form-time-grid">
                <label>新開始時間<input name="replacementStart" type="time" value="${item?.replacement_start_time ?? ""}"></label>
                <label>新結束時間<input name="replacementEnd" type="time" value="${item?.replacement_end_time ?? ""}"></label>
              </div>
            </div>
            <label data-exception-fields="location" ${type === "cancelled" ? raw("hidden") : ""}>
              <span data-exception-location-label>${type === "online" ? "線上課程說明或連結" : "新教室／地點"}</span>
              <input name="replacementLocation" value="${item?.replacement_location ?? ""}" maxlength="120">
            </label>
            <label>備註<textarea name="notes" rows="3" maxlength="500">${item?.notes ?? ""}</textarea></label>
            <p class="section-note">這筆異動只影響指定日期，不會改寫固定課表。</p>
            <p class="form-error" data-schedule-error role="alert"></p>
          </div>
        </div>
      </form>
    </section>
  `);
}

function editorPayload(form, kind, courseId) {
  const values = new FormData(form);
  if (kind === "rule") {
    const startPeriod = CLASS_PERIODS.find((period) => period.number === Number(values.get("startPeriod")));
    const endPeriod = CLASS_PERIODS.find((period) => period.number === Number(values.get("endPeriod")));
    return {
      id: values.get("id") || undefined,
      course_id: courseId,
      semester_id: values.get("semesterId") || null,
      weekday: Number(values.get("weekday")),
      start_time: startPeriod?.startTime ?? values.get("startTime"),
      end_time: endPeriod?.endTime ?? values.get("endTime"),
      week_pattern: values.get("weekPattern"),
      week_numbers: String(values.get("weekNumbers") ?? "").split(/[,，\s]+/).filter(Boolean).map(Number),
      valid_from: values.get("validFrom") || null,
      valid_until: values.get("validUntil") || null,
      location: values.get("location") || null,
      online_url: values.get("onlineUrl") || null,
    };
  }
  return {
    id: values.get("id") || undefined,
    schedule_rule_id: values.get("ruleId"),
    occurrence_date: values.get("occurrenceDate"),
    exception_type: values.get("exceptionType"),
    replacement_date: values.get("replacementDate") || null,
    replacement_start_time: values.get("replacementStart") || null,
    replacement_end_time: values.get("replacementEnd") || null,
    replacement_location: values.get("replacementLocation") || null,
    notes: values.get("notes") || null,
  };
}

export function renderCourseSchedule(root, courseId) {
  let course = getCourse(courseId);
  const context = repositoryContext();
  if (!course || !context) {
    setHTML(root, missingEntityPage({
      title: "無法開啟課表設定",
      heading: course ? "本機資料層尚未就緒" : "找不到這門課程",
      description: "既有課程資料不會受到影響，請返回課程詳情後再試一次。",
      fallback: course ? `/courses/${course.id}` : "/courses",
      actionLabel: "返回課程",
    }));
    return;
  }
  const { repository, service } = context;
  const editor = { kind: "", id: "", dirty: false, pending: false };

  const paint = () => {
    course = getCourse(courseId) ?? course;
    const rules = service.listRules().filter((row) => row.course_id === course.id);
    const ruleIds = new Set(rules.map((row) => row.id));
    const exceptions = service.listExceptions().filter((row) => ruleIds.has(row.schedule_rule_id));
    const semesters = repository.list("semesters");
    setHTML(root, courseSchedulePageMarkup(course, rules, exceptions, semesters, editor));
    bind(rules, exceptions);
  };

  const closeEditor = () => {
    editor.kind = "";
    editor.id = "";
    editor.dirty = false;
    setNavigationGuard(null);
    paint();
  };

  const requestCloseEditor = () => {
    if (!editor.dirty) return closeEditor();
    openConfirm({
      title: "放棄尚未儲存的課表內容？",
      message: "目前輸入仍留在這個裝置上，只有確認放棄才會關閉。",
      confirmLabel: "放棄修改",
      danger: true,
      onConfirm: closeEditor,
    });
  };

  const openEditor = (kind, id = "") => {
    editor.kind = kind;
    editor.id = id;
    editor.dirty = false;
    setNavigationGuard((proceed) => {
      if (!editor.dirty) return proceed();
      openConfirm({
        title: "要放棄課表修改嗎？",
        message: "尚未儲存的內容不會寫入正式課表。",
        confirmLabel: "放棄並離開",
        danger: true,
        onConfirm: () => {
          editor.dirty = false;
          setNavigationGuard(null);
          proceed();
        },
      });
    });
    paint();
    root.querySelector("input:not([type='hidden']), select")?.focus({ preventScroll: true });
  };

  const bind = (rules, exceptions) => {
    qs("[data-schedule-edit-course]", root)?.addEventListener("click", () => {
      openCourseForm({ courseId: course.id, onSaved: paint });
    });
    qs("[data-schedule-import]", root)?.addEventListener("click", () => {
      const defaultSemesterId = rules.find((row) => row.semester_id)?.semester_id ?? "";
      openCourseScheduleImport({
        repository,
        course,
        defaultSemesterId,
        onImported: paint,
      });
    });
    qs("[data-schedule-add-rule]", root)?.addEventListener("click", () => openEditor("rule"));
    qs("[data-schedule-add-exception]", root)?.addEventListener("click", () => openEditor("exception"));
    root.querySelectorAll("[data-schedule-edit-rule]").forEach((button) => button.addEventListener("click", () => openEditor("rule", button.dataset.scheduleEditRule)));
    root.querySelectorAll("[data-schedule-edit-exception]").forEach((button) => button.addEventListener("click", () => openEditor("exception", button.dataset.scheduleEditException)));
    qs("[data-schedule-cancel]", root)?.addEventListener("click", requestCloseEditor);
    const form = qs("[data-schedule-rule-form], [data-schedule-exception-form]", root);
    const syncExceptionFields = () => {
      if (!form?.matches("[data-schedule-exception-form]")) return;
      const type = form.elements.exceptionType.value;
      form.querySelectorAll("[data-exception-fields='moved']").forEach((section) => {
        section.hidden = type !== "moved";
        section.querySelectorAll("input").forEach((input) => { input.disabled = type !== "moved"; });
      });
      form.querySelectorAll("[data-exception-fields='location']").forEach((section) => {
        section.hidden = type === "cancelled";
        section.querySelectorAll("input").forEach((input) => { input.disabled = type === "cancelled"; });
      });
      const locationLabel = qs("[data-exception-location-label]", form);
      if (locationLabel) {
        locationLabel.textContent = type === "online" ? "線上課程說明或連結" : "新教室／地點";
      }
    };
    form?.elements?.exceptionType?.addEventListener("change", syncExceptionFields);
    syncExceptionFields();
    form?.addEventListener("input", () => { editor.dirty = true; });
    form?.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (editor.pending) return;
      const kind = form.matches("[data-schedule-rule-form]") ? "rule" : "exception";
      const submit = form.querySelector("[type='submit']");
      const errorNode = qs("[data-schedule-error]", form);
      const payload = editorPayload(form, kind, course.id);
      if (kind === "rule" && (!payload.start_time || !payload.end_time || payload.end_time <= payload.start_time)) {
        errorNode.textContent = "請選擇有效的開始與結束節次；結束節次必須晚於開始節次。";
        return;
      }
      editor.pending = true;
      submit.disabled = true;
      submit.textContent = "儲存中";
      const operation = await runOperation({
        key: `course-schedule:${kind}:${editor.id || "new"}`,
        label: kind === "rule" ? "儲存上課規則" : "儲存臨時異動",
        location: `課程 → ${course.name} → 課表設定`,
        blockedAction: "儲存課表內容",
        recommendation: "輸入內容仍保留在畫面上，請修正後重試。",
        execute: () => kind === "rule"
          ? service.saveRule(payload)
          : service.saveException(payload),
      });
      editor.pending = false;
      if (operation.ok && operation.value?.ok) return closeEditor();
      submit.disabled = false;
      submit.textContent = "儲存";
      errorNode.textContent = operation.error?.message || operation.value?.reason || "課表內容未儲存，請檢查欄位。";
    });

    root.querySelectorAll("[data-schedule-delete-rule]").forEach((button) => button.addEventListener("click", () => {
      const rule = rules.find((row) => row.id === button.dataset.scheduleDeleteRule);
      if (!rule) return;
      openConfirm({
        title: "刪除這條上課規則？",
        message: "相關臨時異動會一併移入垃圾桶，其他課程與作業不受影響。",
        confirmLabel: "移到垃圾桶",
        danger: true,
        onConfirm: async () => {
          const result = await service.removeRule(rule.id);
          if (result.ok) paint();
        },
      });
    }));
    root.querySelectorAll("[data-schedule-delete-exception]").forEach((button) => button.addEventListener("click", () => {
      const item = exceptions.find((row) => row.id === button.dataset.scheduleDeleteException);
      if (!item) return;
      openConfirm({
        title: "刪除這筆臨時異動？",
        message: "固定上課規則不會被修改。",
        confirmLabel: "刪除異動",
        danger: true,
        onConfirm: async () => {
          const result = await service.removeException(item.id);
          if (result.ok) paint();
        },
      });
    }));
  };

  paint();
}
