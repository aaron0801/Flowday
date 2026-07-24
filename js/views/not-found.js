import { html, setHTML } from "../utils/dom.js";

export function renderNotFound(root) {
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
