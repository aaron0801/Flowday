import { showToast } from "../components/feedback.js";
import { backHeader, missingEntityPage } from "../components/ui.js";
import { runOperation, withPendingButton } from "../diagnostics/operations.js";
import { buildExamReviewPlan, selectExamRecord } from "../exams/selectors.js";
import { flowdayRuntime } from "../platform/runtime.js";
import { navigate } from "../router.js";
import { formatLocalDate } from "../utils/date.js";
import { html, qs, raw, setHTML } from "../utils/dom.js";

function examDateLabel(exam) {
  if (!exam.start_date) return "未設定日期";
  return `${formatLocalDate(exam.start_date, { year: "numeric", weekday: "short" })}${exam.start_time ? ` ${String(exam.start_time).slice(0, 5)}` : "・全天"}`;
}

function detailRows(record) {
  const detail = record.detail;
  if (!detail) return "";
  const rows = [
    ["範圍", detail.scope],
    ["題型", Array.isArray(detail.question_types) ? detail.question_types.join("、") : ""],
    ["教室", detail.room],
    ["座位", detail.seat],
    ["開書", detail.open_book == null ? "" : detail.open_book ? "可以" : "不可以"],
    ["可攜帶", Array.isArray(detail.allowed_items) ? detail.allowed_items.join("、") : ""],
  ].filter(([, value]) => value);
  if (!rows.length) return "";
  return raw(html`
    <dl class="exam-detail-list settings-group">
      ${rows.map(([label, value]) => raw(html`
        <div><dt>${label}</dt><dd>${value}</dd></div>
      `))}
    </dl>
  `);
}

function checklistMarkup(items, label) {
  if (!items.length) return "";
  return raw(html`
    <div class="exam-checklist settings-group" aria-label="${label}">
      ${items.map((item) => raw(html`
        <label class="exam-check-row">
          <input type="checkbox" data-exam-block="${item.id}" ${item.completed ? raw("checked") : ""} />
          <span>${item.content}</span>
        </label>
      `))}
    </div>
  `);
}

export function examDetailMarkup(record, plan) {
  const exam = record.exam;
  const completed = exam.status === "completed";
  return html`
    <div class="page exam-detail-page">
      ${backHeader("考試詳情", "/exams", raw(html`
        <button class="text-button" type="button" data-exam-edit>編輯</button>
      `))}
      <section class="exam-detail-hero">
        <span>${record.course?.name ?? "未分類課程"}</span>
        <h2>${exam.title}</h2>
        <p>${examDateLabel(exam)}</p>
        <div class="exam-progress-summary">
          <span>${plan.totalTopics ? `複習 ${plan.completedCount}／${plan.totalTopics}` : "尚未建立複習主題"}</span>
          ${Number.isFinite(plan.progress) ? raw(html`<strong>${plan.progress}%</strong>`) : ""}
        </div>
      </section>
      ${detailRows(record)}
      ${record.reviewTopics.length
        ? raw(html`
            <section class="page-section">
              <div class="section-heading"><h2>複習主題</h2><span class="section-count">${record.reviewTopics.length} 項</span></div>
              ${checklistMarkup(record.reviewTopics, "複習主題")}
            </section>
          `)
        : ""}
      ${record.packingItems.length
        ? raw(html`
            <section class="page-section">
              <div class="section-heading"><h2>考試攜帶物品</h2><span class="section-count">${record.packingItems.length} 項</span></div>
              ${checklistMarkup(record.packingItems, "考試攜帶物品")}
            </section>
          `)
        : ""}
      ${plan.days.length && plan.remainingCount
        ? raw(html`
            <section class="page-section">
              <div class="section-heading"><h2>複習安排</h2><span class="section-count">${plan.remainingCount} 項待複習</span></div>
              <div class="exam-review-days">
                ${plan.days.filter((day) => day.topics.length).map((day) => raw(html`
                  <div class="exam-review-day">
                    <strong>${formatLocalDate(day.date, { weekday: "short" })}</strong>
                    <span>${day.topics.map((item) => item.topic.content).join("、")}</span>
                  </div>
                `))}
              </div>
            </section>
          `)
        : ""}
      ${!record.reviewTopics.length && !record.packingItems.length && !record.detail
        ? raw(html`
            <div class="agenda-inline-empty exam-inline-empty">
              <span class="agenda-inline-empty-icon" aria-hidden="true">✓</span>
              <span><strong>尚未加入考試細節</strong><small>考試日期與標題已安全保留，可從收件匣整理更多資訊。</small></span>
            </div>
          `)
        : ""}
      <div class="exam-detail-actions">
        <button class="button ${completed ? "secondary" : "primary"}" type="button" data-exam-complete>
          ${completed ? "重新開啟考試" : "標記考試完成"}
        </button>
      </div>
    </div>
  `;
}

export function renderExamDetail(root, examId) {
  const runtime = flowdayRuntime();
  const snapshot = runtime?.repository?.snapshot?.() ?? {};
  const record = selectExamRecord({
    things: snapshot.things ?? [],
    examDetails: snapshot.exam_details ?? [],
    itemBlocks: snapshot.item_blocks ?? [],
    courses: snapshot.courses ?? [],
  }, examId);
  if (!record) {
    setHTML(root, missingEntityPage({
      title: "考試詳情",
      heading: "找不到這場考試",
      description: "考試可能已刪除，或目前裝置尚未完成同步。",
      fallback: "/exams",
      actionLabel: "返回考試",
    }));
    return;
  }
  const plan = buildExamReviewPlan(record);
  setHTML(root, examDetailMarkup(record, plan));
  qs("[data-exam-edit]", root)?.addEventListener("click", () => navigate(`/exams/${examId}/edit`));

  root.querySelectorAll("[data-exam-block]").forEach((control) => {
    control.addEventListener("change", async () => {
      const block = runtime.repository.get("item_blocks", control.dataset.examBlock);
      if (!block) {
        control.checked = !control.checked;
        showToast("這個項目已不存在，請返回後再試一次");
        return;
      }
      control.disabled = true;
      const operation = await runOperation({
        key: `exam:block:${block.id}`,
        label: "更新考試項目",
        location: `考試 → ${record.exam.title}`,
        blockedAction: "更新複習或攜帶項目",
        reason: "目前無法將變更寫入這台裝置",
        recommendation: "內容仍保留；請稍後再試一次。",
        execute: () => runtime.repository.mutate("item_blocks", {
          ...block,
          completed: control.checked,
        }, { baseRevision: block.revision }),
      });
      if (!operation.ok) {
        control.checked = !control.checked;
        control.disabled = false;
        return;
      }
      renderExamDetail(root, examId);
    });
  });
  qs("[data-exam-complete]", root)?.addEventListener("click", (event) => {
    withPendingButton(event.currentTarget, "儲存中…", async () => {
      const reopen = runtime.repository.get("things", examId)?.status === "completed";
      const operation = await runOperation({
        key: `exam:complete:${examId}`,
        label: reopen ? "重新開啟考試" : "完成考試",
        location: `考試 → ${record.exam.title}`,
        blockedAction: reopen ? "重新開啟考試" : "標記考試完成",
        reason: "目前無法將考試狀態寫入這台裝置",
        recommendation: "考試資料仍保留；請稍後再試一次。",
        execute: () => {
          const current = runtime.repository.get("things", examId);
          if (!current) throw new Error("Exam no longer exists");
          return runtime.repository.mutate("things", {
            ...current,
            status: reopen ? "planned" : "completed",
            completed_at: reopen ? null : new Date().toISOString(),
          }, { baseRevision: current.revision });
        },
      });
      if (!operation.ok) return;
      showToast(reopen ? "考試已重新開啟" : "考試已標記完成");
      renderExamDetail(root, examId);
    });
  });
}
