import { showToast } from "../components/feedback.js";
import { backHeader } from "../components/ui.js";
import { runSystemHealthCheck } from "../diagnostics/health-check.js";
import {
  buildDiagnosticInfo,
  buildDiagnosticReport,
  buildRuntimeDiagnosticSnapshot,
  copyDiagnosticReport,
  diagnosticReportText,
} from "../diagnostics/report.js";
import { getState } from "../state.js";
import { flowdayRuntime } from "../platform/runtime.js";
import { formatDateTime } from "../utils/date.js";
import { html, qs, raw, setHTML } from "../utils/dom.js";

function statusText(value) {
  if (value === true) return "上線";
  if (value === false) return "離線";
  return "未知";
}

function infoRow(label, value) {
  return raw(html`
    <div class="diagnostic-info-row">
      <dt>${label}</dt>
      <dd>${value ?? "未知"}</dd>
    </div>
  `);
}

function downloadReport(report) {
  const blob = new Blob([JSON.stringify(report, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `flowday-diagnostics-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function renderDiagnosticInfo(root, { signal = null } = {}) {
  const state = getState();
  const runtimeSnapshot = await buildRuntimeDiagnosticSnapshot();
  if (signal?.aborted) return;
  const info = buildDiagnosticInfo({
    state,
    route: window.location.hash,
    runtimeSnapshot,
  });
  setHTML(root, html`
    <div class="page diagnostic-info-page">
      ${backHeader("診斷資訊", "/diagnostics")}

      <section class="diagnostic-status-banner is-${info.health.status === "正常" ? "healthy" : info.health.status === "發現問題" ? "error" : "warning"}">
        <span>系統狀態</span>
        <strong>${info.health.status}</strong>
        <small>${info.health.checkedAt ? `上次檢查：${formatDateTime(info.health.checkedAt)}` : "尚未執行完整檢查"}</small>
      </section>

      <section class="page-section">
        <div class="section-heading"><h2>版本與環境</h2></div>
        <dl class="diagnostic-info-list">
          ${infoRow("App 版本", info.appVersion)}
          ${infoRow("Build ID", info.buildId)}
          ${infoRow("Git Commit", info.gitCommit)}
          ${infoRow("環境", info.environmentName)}
          ${infoRow("Base Path", info.basePath)}
          ${infoRow("Local DB Schema", info.localDbSchemaVersion)}
          ${infoRow("Cloud DB Schema", info.cloudDbSchemaVersion)}
          ${infoRow("Supabase Project", info.supabaseProjectRef)}
          ${infoRow("Parser", info.parserVersion)}
          ${infoRow("Service Worker", info.serviceWorker)}
          ${infoRow("Service Worker Scope", info.serviceWorkerScope)}
          ${infoRow("Cache", info.cacheVersion)}
          ${infoRow("設定 Cache", info.configuredCacheName)}
          ${infoRow("校務 Schema", info.schoolCalendarSchemaVersion)}
          ${infoRow("校務資料", info.schoolCalendarDataVersion)}
          ${infoRow("Route", info.route)}
          ${infoRow("模式", info.browserMode)}
          ${infoRow("Viewport", `${info.viewport.width} × ${info.viewport.height}`)}
          ${infoRow("可視區域", `${info.visualViewport.width} × ${info.visualViewport.height}`)}
          ${infoRow("主題", info.theme)}
          ${infoRow("語言", info.language)}
          ${infoRow("網路", statusText(info.online))}
        </dl>
      </section>

      <section class="page-section">
        <div class="section-heading"><h2>帳號、離線與同步</h2></div>
        <dl class="diagnostic-info-list">
          ${infoRow("登入狀態", info.loginStatus)}
          ${infoRow("使用者 ID", info.maskedUserId)}
          ${infoRow("同步狀態", info.syncStatus)}
          ${infoRow("等待同步", info.pendingOutbox === null ? "未知" : `${info.pendingOutbox} 項`)}
          ${infoRow("衝突", info.conflictCount === null ? "未知" : `${info.conflictCount} 項`)}
          ${infoRow("最後同步", info.lastSuccessfulSync ? formatDateTime(info.lastSuccessfulSync) : "尚未成功同步")}
          ${infoRow("IndexedDB", info.indexedDbStatus)}
        </dl>
      </section>

      <section class="page-section">
        <div class="section-heading"><h2>安全摘要</h2></div>
        <dl class="diagnostic-info-list">
          ${infoRow("課程", `${info.entityCounts.courses} 門`)}
          ${infoRow("作業", `${info.entityCounts.assignments} 份`)}
          ${infoRow("製作步驟", `${info.entityCounts.tasks} 項`)}
          ${infoRow("交付項目", `${info.entityCounts.deliverables} 項`)}
          ${infoRow("問題", `${info.issueSummary.total} 項`)}
          ${infoRow("未解決", `${info.issueSummary.unresolved} 項`)}
          ${infoRow("嚴重", `${info.issueSummary.critical} 項`)}
          ${infoRow("作業顯示", info.viewModes.assignments === "compact" ? "緊湊" : "詳細")}
          ${infoRow("課程顯示", info.viewModes.courses === "compact" ? "緊湊" : "詳細")}
          ${infoRow("進階篩選", `${info.activeFilters.advancedCount} 項`)}
        </dl>
      </section>

      <section class="page-section">
        <div class="section-heading"><h2>校務行事曆</h2></div>
        <dl class="diagnostic-info-list">
          ${infoRow("功能", info.schoolCalendar.enabled ? "啟用" : "停用")}
          ${infoRow("學校 ID", info.schoolCalendar.schoolId)}
          ${infoRow("學年度", info.schoolCalendar.academicYear)}
          ${infoRow("資料版本", info.schoolCalendar.sourceRevision)}
          ${infoRow("官方更新", info.schoolCalendar.sourceUpdatedAt)}
          ${infoRow("事件", `${info.schoolCalendar.eventCount} 項`)}
          ${infoRow("隱藏", `${info.schoolCalendar.hiddenEventCount} 項`)}
          ${infoRow("官方變更", `${info.schoolCalendar.sourceChangedCount} 項`)}
          ${infoRow("最近匯入", info.schoolCalendar.lastImportAt)}
          ${infoRow("最近提醒檢查", info.schoolCalendar.lastReminderCheck)}
          ${infoRow("ICS 匯出", info.schoolCalendar.icsExportSupported ? "支援" : "需手動儲存")}
          ${infoRow("背景推播", "未啟用；App 關閉時使用 Apple 行事曆提醒")}
          ${infoRow("AI 雲端解析", info.aiProviderStatus === "enabled" ? "已啟用" : "尚未設定")}
        </dl>
      </section>

      <section class="page-section">
        <div class="section-heading"><h2>已知限制</h2></div>
        <ul class="diagnostic-limitations">
          ${info.knownLimitations.map((item) => raw(html`<li>${item}</li>`))}
        </ul>
      </section>

      <div class="diagnostic-actions">
        <button class="button primary full" type="button" data-run-health-check>
          立即執行系統檢查
        </button>
        <button class="button secondary full" type="button" data-copy-diagnostic>
          複製診斷報告
        </button>
        <button class="button ghost full" type="button" data-export-diagnostic>
          匯出診斷報告
        </button>
      </div>

      <div class="manual-copy-panel" hidden data-manual-copy>
        <label for="manual-diagnostic-copy">Safari 無法自動複製，請手動選取</label>
        <textarea id="manual-diagnostic-copy" readonly></textarea>
      </div>

      <p class="diagnostics-privacy-note">
        此頁只顯示版本、裝置環境、數量與安全摘要，不包含作業全文、老師姓名、公告內容、Token、密碼或完整網址參數。
      </p>
    </div>
  `);

  qs("[data-run-health-check]", root)?.addEventListener("click", async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    button.setAttribute("aria-busy", "true");
    button.textContent = "檢查中…";
    await runSystemHealthCheck({ state: getState(), runtime: flowdayRuntime() });
    showToast("系統檢查已完成");
    renderDiagnosticInfo(root);
  });

  qs("[data-copy-diagnostic]", root)?.addEventListener("click", async () => {
    const report = buildDiagnosticReport({
      state: getState(),
      route: window.location.hash,
      runtimeSnapshot,
    });
    const text = diagnosticReportText(report);
    const result = await copyDiagnosticReport(text);
    if (result.ok) {
      showToast("診斷報告已複製");
      return;
    }
    const panel = qs("[data-manual-copy]", root);
    const textarea = qs("#manual-diagnostic-copy", root);
    panel.hidden = false;
    textarea.value = result.manualText;
    textarea.focus();
    textarea.select();
    showToast("無法自動複製，請手動選取文字");
  });

  qs("[data-export-diagnostic]", root)?.addEventListener("click", () => {
    downloadReport(buildDiagnosticReport({
      state: getState(),
      route: window.location.hash,
      runtimeSnapshot,
    }));
    showToast("診斷報告已匯出");
  });
}
