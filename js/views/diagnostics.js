import { showToast } from "../components/feedback.js";
import { icon } from "../components/icons.js";
import { emptyState, pageHeader } from "../components/ui.js";
import {
  clearResolvedIssues,
  diagnosticsSummary,
  exportDiagnostics,
  filterDiagnosticIssues,
  getIssues,
  reportIssue,
} from "../diagnostics/diagnostics.js";
import { runSystemHealthCheck } from "../diagnostics/health-check.js";
import { openConfirm } from "../modals/sheet.js";
import { flowdayRuntime } from "../platform/runtime.js";
import { navigate, previousRoute } from "../router.js";
import { getState } from "../state.js";
import { formatDateTime } from "../utils/date.js";
import { html, qs, qsa, raw, setHTML } from "../utils/dom.js";

const FILTERS = Object.freeze([
  ["all", "全部"],
  ["unresolved", "未解決"],
  ["resolved", "已恢復"],
  ["critical", "嚴重"],
  ["current", "目前頁面"],
]);

let activeFilter = "all";
let contextRoute = "#/";

function severityClass(severity) {
  if (severity === "嚴重") return "is-critical";
  if (severity === "錯誤") return "is-error";
  if (severity === "警告") return "is-warning";
  return "is-info";
}

function issueTime(value) {
  return formatDateTime(value) || "時間未知";
}

function issueCard(issue) {
  return raw(html`
    <a class="diagnostic-card" href="#/diagnostics/${issue.id}" data-issue-id="${issue.id}">
      <span class="issue-severity-mark ${severityClass(issue.severity)}" aria-label="${issue.severity}"></span>
      <span class="diagnostic-card-copy">
        <span class="diagnostic-card-title">${issue.title}</span>
        <span class="diagnostic-card-location">${issue.location}</span>
        <span class="diagnostic-card-meta">
          ${issueTime(issue.lastOccurredAt)}
          ${issue.count > 1 ? raw(html`<span>發生 ${issue.count} 次</span>`) : ""}
        </span>
      </span>
      <span class="diagnostic-card-status ${issue.resolved ? "is-resolved" : ""}">
        ${issue.resolved ? "已恢復" : "未解決"}
      </span>
      <span class="diagnostic-card-chevron" aria-hidden="true">›</span>
    </a>
  `);
}

function downloadDiagnostics() {
  try {
    const payload = exportDiagnostics();
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `flowday-diagnostics-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast("診斷報告已匯出");
  } catch (error) {
    reportIssue({
      type: "export-failed",
      location: "問題中心",
      blockedAction: "匯出診斷報告",
      error,
      technicalSummary: error?.message,
    });
  }
}

export function renderDiagnostics(root) {
  if (!["all", "unresolved", "resolved", "critical", "current"].includes(activeFilter)) {
    activeFilter = "all";
  }
  const from = previousRoute();
  if (from && !from.startsWith("#/diagnostics")) contextRoute = from;
  const issues = getIssues();
  const visibleIssues = filterDiagnosticIssues(issues, activeFilter, contextRoute);
  const summary = diagnosticsSummary();
  const resolvedCount = issues.filter((issue) => issue.resolved).length;

  setHTML(root, html`
    <div class="page diagnostics-page">
      ${pageHeader({
        eyebrow: "系統與診斷",
        title: "已檢查到的問題",
        action: raw(html`
          <button class="icon-button" type="button" data-report-issue aria-label="回報其他問題">
            ${raw(icon("plus"))}
          </button>
        `),
      })}

      <section class="diagnostics-summary" aria-label="系統狀態摘要">
        <div class="diagnostic-status-card ${summary.status === "正常" ? "is-healthy" : ""}">
          <span>系統狀態</span>
          <strong>${summary.status}</strong>
        </div>
        <div class="diagnostic-metric">
          <span>嚴重問題</span>
          <strong>${summary.critical}</strong>
        </div>
        <div class="diagnostic-metric">
          <span>未解決</span>
          <strong>${summary.unresolved}</strong>
        </div>
        <div class="diagnostic-metric">
          <span>最近紀錄</span>
          <strong>${summary.lastCheckedAt ? issueTime(summary.lastCheckedAt) : "尚無紀錄"}</strong>
        </div>
      </section>

      <div class="diagnostic-filter-row" role="tablist" aria-label="問題篩選">
        ${FILTERS.map(([value, label]) => raw(html`
          <button
            class="filter-chip ${activeFilter === value ? "is-active" : ""}"
            type="button"
            role="tab"
            aria-selected="${activeFilter === value}"
            data-diagnostic-filter="${value}"
          >${label}</button>
        `))}
      </div>

      <div class="diagnostics-toolbar">
        <span>${visibleIssues.length} 項</span>
        <div>
          <button class="text-button" type="button" data-run-health>重新檢查</button>
          <button class="text-button" type="button" data-diagnostic-info>診斷資訊</button>
          <button class="text-button" type="button" data-export-diagnostics>匯出報告</button>
          ${resolvedCount
            ? raw(html`<button class="text-button" type="button" data-clear-resolved>清除已解決</button>`)
            : ""}
        </div>
      </div>

      <section class="diagnostics-list" aria-live="polite">
        ${visibleIssues.length
          ? visibleIssues.map(issueCard)
          : emptyState({
              title: activeFilter === "all" ? "目前沒有問題紀錄" : "沒有符合篩選的問題",
              description: activeFilter === "all"
                ? "Flowday 會在操作失敗或系統檢查發現異常時，將可處理的資訊放在這裡。"
                : "切換其他篩選條件查看問題。",
              actionLabel: activeFilter === "all" ? "回報其他問題" : "查看全部",
              action: activeFilter === "all" ? "report-issue" : "show-all-issues",
            })}
      </section>

      <p class="diagnostics-privacy-note">
        問題紀錄只保存在這台裝置，不會自動包含公告全文、老師姓名、剪貼簿、Token 或密碼。
      </p>
    </div>
  `);

  qsa("[data-diagnostic-filter]", root).forEach((button) => {
    button.addEventListener("click", () => {
      activeFilter = button.dataset.diagnosticFilter;
      renderDiagnostics(root);
    });
  });
  qs("[data-report-issue]", root)?.addEventListener("click", () => navigate("/diagnostics/report"));
  qs("[data-empty-action='report-issue']", root)?.addEventListener("click", () =>
    navigate("/diagnostics/report"),
  );
  qs("[data-empty-action='show-all-issues']", root)?.addEventListener("click", () => {
    activeFilter = "all";
    renderDiagnostics(root);
  });
  qs("[data-export-diagnostics]", root)?.addEventListener("click", downloadDiagnostics);
  qs("[data-diagnostic-info]", root)?.addEventListener("click", () => navigate("/diagnostics/info"));
  qs("[data-run-health]", root)?.addEventListener("click", async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    button.textContent = "檢查中…";
    await runSystemHealthCheck({ state: getState(), runtime: flowdayRuntime() });
    showToast("系統檢查已完成");
    renderDiagnostics(root);
  });
  qs("[data-clear-resolved]", root)?.addEventListener("click", () => {
    openConfirm({
      title: "清除已解決問題？",
      message: `將移除 ${resolvedCount} 筆已恢復的紀錄；尚未解決的問題會保留。`,
      confirmLabel: "清除已解決",
      onConfirm: () => {
        const removed = clearResolvedIssues();
        renderDiagnostics(root);
        showToast(`已清除 ${removed} 筆已解決問題`);
      },
    });
  });
}
