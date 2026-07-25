import { html, setHTML } from "../utils/dom.js";
import { reportIssue } from "../diagnostics/diagnostics.js";

export function renderNotFound(root) {
  reportIssue({
    type: "route-error",
    fingerprint: "route:not-found",
    title: "目前頁面不存在",
    location: "Flowday 導覽",
    blockedAction: "開啟指定頁面",
    reason: "網址路徑無法對應到 Flowday 頁面",
    recommendation: "返回首頁後重新選擇功能。",
    severity: "警告",
  });
  setHTML(
    root,
    html`
      <div class="page">
        <div class="empty-state card">
          <div class="empty-state-content">
            <h1>找不到這個頁面</h1>
            <p>網址可能不完整，請回到首頁繼續。</p>
            <a class="button primary" href="#/">返回首頁</a>
          </div>
        </div>
      </div>
    `,
  );
}
