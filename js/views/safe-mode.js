import { clearToast, showToast } from "../components/feedback.js";
import { updatePreferences } from "../data/durable-actions.js";
import { runSystemHealthCheck } from "../diagnostics/health-check.js";
import { buildDiagnosticReport } from "../diagnostics/report.js";
import { leaveSafeMode, renderMinimalSafeModeFallback, safeModeState } from "../diagnostics/safe-mode.js";
import { closeAllOverlays, navigate } from "../router.js";
import { flowdayRuntime } from "../platform/runtime.js";
import {
  getState,
  resetAssignmentListFilters,
} from "../state.js";
import { html, qs, raw, setHTML } from "../utils/dom.js";

function exportReport() {
  const payload = buildDiagnosticReport({ state: getState(), route: window.location.hash });
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `flowday-safe-diagnostics-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function renderSafeMode(root) {
  try {
    const state = safeModeState();
    setHTML(root, html`
      <div class="page safe-mode-page">
        <header class="safe-mode-header">
          <p>Flowday 恢復工具</p>
          <h1>安全模式</h1>
          <span>資料不會被清除</span>
        </header>

        <section class="safe-mode-intro">
          <h2>Flowday 沒有完整載入</h2>
          <p>你可以先執行下列安全操作。作業、課程、貼上原文、稱呼與其他重要資料都會保留。</p>
          ${state.reason ? raw(html`<small>進入原因：${state.reason}</small>`) : ""}
        </section>

        <section class="safe-mode-actions" aria-label="安全恢復操作">
          <button type="button" data-safe-home>返回首頁</button>
          <button type="button" data-safe-close-overlays>關閉所有浮層</button>
          <button type="button" data-safe-clear-filters>清除暫時搜尋與篩選</button>
          <button type="button" data-safe-reset-view>重設顯示偏好</button>
          <button type="button" data-safe-reload>重新載入 App Shell</button>
          <button type="button" data-safe-health>執行系統檢查</button>
          <button type="button" data-safe-issues>查看已檢查到的問題</button>
          <button type="button" data-safe-export>匯出診斷報告</button>
        </section>

        <p class="diagnostics-privacy-note">
          安全模式不會清除作業、課程或個人化設定。若問題持續，請先匯出診斷報告。
        </p>
      </div>
    `);

    qs("[data-safe-home]", root)?.addEventListener("click", () => {
      leaveSafeMode();
      navigate("/", { replace: true, bypassGuard: true });
    });
    qs("[data-safe-close-overlays]", root)?.addEventListener("click", () => {
      closeAllOverlays(() => showToast("浮層已關閉"));
    });
    qs("[data-safe-clear-filters]", root)?.addEventListener("click", () => {
      resetAssignmentListFilters();
      showToast("暫時搜尋與篩選已清除");
    });
    qs("[data-safe-reset-view]", root)?.addEventListener("click", async () => {
      const { displayName, greetingEnabled, theme } = getState().preferences;
      await updatePreferences({
        displayName,
        greetingEnabled,
        theme,
        assignmentViewMode: "detailed",
        courseViewMode: "detailed",
      });
      showToast("顯示偏好已重設，個人資料已保留");
    });
    qs("[data-safe-reload]", root)?.addEventListener("click", () => window.location.reload());
    qs("[data-safe-health]", root)?.addEventListener("click", async (event) => {
      const button = event.currentTarget;
      button.disabled = true;
      button.textContent = "檢查中…";
      await runSystemHealthCheck({ state: getState(), runtime: flowdayRuntime() });
      button.disabled = false;
      button.textContent = "重新執行系統檢查";
      showToast("系統檢查已完成");
    });
    qs("[data-safe-issues]", root)?.addEventListener("click", () => {
      leaveSafeMode();
      navigate("/diagnostics", { replace: true, bypassGuard: true });
    });
    qs("[data-safe-export]", root)?.addEventListener("click", () => {
      exportReport();
      showToast("診斷報告已匯出");
    });
  } catch {
    clearToast();
    renderMinimalSafeModeFallback(root);
  }
}
