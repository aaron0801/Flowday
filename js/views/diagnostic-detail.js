import { showToast } from "../components/feedback.js";
import {
  canRetryIssue,
  getIssue,
  issueCopyText,
  reportIssue,
  resolveIssue,
  retryIssue,
} from "../diagnostics/diagnostics.js";
import { navigate } from "../router.js";
import { formatDateTime } from "../utils/date.js";
import { html, qs, raw, setHTML } from "../utils/dom.js";

async function copyText(value) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(value);
    return;
  }
  const textarea = document.createElement("textarea");
  textarea.value = value;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.append(textarea);
  textarea.select();
  const copied = document.execCommand?.("copy");
  textarea.remove();
  if (!copied) throw new Error("Copy unavailable");
}

function technicalDetails(issue) {
  return raw(html`
    <details class="diagnostic-technical">
      <summary>技術資訊</summary>
      <dl>
        <div><dt>錯誤類型</dt><dd>${issue.technical.name || "未提供"}</dd></div>
        <div><dt>安全摘要</dt><dd>${issue.technical.summary || "未提供"}</dd></div>
        <div><dt>App 版本</dt><dd>${issue.appVersion}</dd></div>
        <div><dt>Build</dt><dd>${issue.buildId}</dd></div>
        <div><dt>Git Commit</dt><dd>${issue.gitCommit}</dd></div>
        <div><dt>Route</dt><dd>${issue.route}</dd></div>
        <div><dt>模式</dt><dd>${issue.displayMode}</dd></div>
        <div><dt>Viewport</dt><dd>${issue.viewport.width ?? "未知"} × ${issue.viewport.height ?? "未知"}</dd></div>
        <div><dt>網路</dt><dd>${issue.networkState}</dd></div>
      </dl>
    </details>
  `);
}

export function renderDiagnosticDetail(root, issueId) {
  const issue = getIssue(issueId);
  if (!issue) {
    navigate("/diagnostics", { replace: true, bypassGuard: true });
    return;
  }
  const canRetry = canRetryIssue(issue.id);
  setHTML(root, html`
    <div class="page diagnostic-detail-page">
      <header class="detail-header diagnostic-detail-header">
        <button class="icon-button" type="button" data-action="back" data-fallback="/diagnostics" aria-label="返回問題中心">
          <span aria-hidden="true">‹</span>
        </button>
        <h1>${issue.title}</h1>
        <span></span>
      </header>

      <div class="diagnostic-detail-status">
        <span class="severity-label is-${issue.severity === "嚴重" ? "critical" : issue.severity === "錯誤" ? "error" : issue.severity === "警告" ? "warning" : "info"}">
          ${issue.severity}
        </span>
        <span>${issue.resolved ? "已恢復" : "尚未解決"}</span>
        ${issue.count > 1 ? raw(html`<span>發生 ${issue.count} 次</span>`) : ""}
      </div>

      <section class="diagnostic-explanation">
        <div>
          <span class="diagnostic-label">發生了什麼</span>
          <p>${issue.description}</p>
        </div>
        <div>
          <span class="diagnostic-label">發生位置</span>
          <p>${issue.location}</p>
        </div>
        <div>
          <span class="diagnostic-label">無法操作</span>
          <p>${issue.blockedAction}</p>
        </div>
        <div>
          <span class="diagnostic-label">可能原因</span>
          <p>${issue.reason}</p>
        </div>
        <div class="diagnostic-recommendation">
          <span class="diagnostic-label">建議處理方式</span>
          <p>${issue.recommendation}</p>
        </div>
      </section>

      ${issue.reproductionSteps.length
        ? raw(html`
          <section class="diagnostic-steps">
            <h2>可重現步驟</h2>
            <ol>${issue.reproductionSteps.map((step) => raw(html`<li>${step}</li>`))}</ol>
          </section>
        `)
        : ""}

      ${issue.userNotes
        ? raw(html`<section class="diagnostic-note"><h2>備註</h2><p>${issue.userNotes}</p></section>`)
        : ""}

      <p class="diagnostic-timestamp">最後發生：${formatDateTime(issue.lastOccurredAt)}</p>
      <p class="diagnostic-context">版本 ${issue.appVersion} · ${issue.route}</p>

      <div class="diagnostic-actions">
        ${canRetry
          ? raw(html`<button class="button primary full" type="button" data-retry-issue>重新嘗試</button>`)
          : ""}
        <button class="button secondary full" type="button" data-toggle-resolved>
          ${issue.resolved ? "標記為未解決" : "標記已解決"}
        </button>
        <button class="button ghost full" type="button" data-copy-issue>複製問題資訊</button>
        ${issue.type === "health-check"
          ? raw(html`<button class="button ghost full" type="button" data-view-health>查看診斷資訊</button>`)
          : ""}
      </div>

      ${technicalDetails(issue)}
    </div>
  `);

  qs("[data-retry-issue]", root)?.addEventListener("click", async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    button.textContent = "重新嘗試中…";
    const result = await retryIssue(issue.id);
    if (result.ok) {
      showToast("操作已恢復");
      renderDiagnosticDetail(root, issue.id);
      return;
    }
    button.disabled = false;
    button.textContent = "重新嘗試";
    showToast(result.reason || "目前仍無法完成操作");
  });
  qs("[data-toggle-resolved]", root).addEventListener("click", () => {
    resolveIssue(issue.id, !issue.resolved);
    renderDiagnosticDetail(root, issue.id);
    showToast(issue.resolved ? "已重新標記為未解決" : "問題已標記解決");
  });
  qs("[data-copy-issue]", root).addEventListener("click", async () => {
    try {
      await copyText(issueCopyText(issue));
      showToast("問題資訊已複製");
    } catch (error) {
      reportIssue({
        type: "export-failed",
        title: "問題資訊無法複製",
        location: "問題中心 → 問題詳情",
        blockedAction: "複製問題資訊",
        reason: "Safari 沒有允許目前頁面使用剪貼簿",
        recommendation: "展開技術資訊後手動選取，或匯出診斷報告。",
        error,
      });
      showToast("Safari 暫時無法複製，請展開技術資訊後手動選取");
    }
  });
  qs("[data-view-health]", root)?.addEventListener("click", () => navigate("/diagnostics/info"));
}
