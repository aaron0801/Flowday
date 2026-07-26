import { migrateLegacyData } from "../data/legacy-migration.js";
import { html, qs, raw, setHTML } from "../utils/dom.js";

export function renderLegacyOnboarding(root, {
  runtime,
  onComplete,
} = {}) {
  const inspection = runtime?.legacy;
  if (!inspection?.hasData) {
    onComplete?.();
    return;
  }
  const summary = inspection.summary;
  setHTML(root, html`
    <main class="page onboarding-page" aria-labelledby="legacy-title">
      <header class="onboarding-header">
        <p class="eyebrow">資料移轉</p>
        <h1 id="legacy-title">找到這台裝置上的 Flowday 資料</h1>
        <p>舊資料在完成匯入與同步前不會刪除。</p>
      </header>
      <section class="onboarding-summary settings-group" aria-label="舊資料摘要">
        <div class="settings-row"><span>課程</span><strong>${summary.courseCount} 門</strong></div>
        <div class="settings-row"><span>作業</span><strong>${summary.assignmentCount} 份</strong></div>
        <div class="settings-row"><span>校務狀態</span><strong>${summary.schoolStateCount} 項</strong></div>
        <div class="settings-row"><span>設定</span><strong>${summary.preferenceCount} 項</strong></div>
        <div class="settings-row"><span>資料來源</span><strong>${summary.sourceVersion}</strong></div>
      </section>
      ${summary.note ? raw(html`<p class="prototype-note">${summary.note}</p>`) : ""}
      <div class="stack onboarding-actions">
        <button class="button primary full" type="button" data-legacy-merge>合併至我的帳號</button>
        <button class="button secondary full" type="button" data-legacy-empty>建立空白帳號</button>
        <button class="button ghost full" type="button" data-legacy-later>稍後處理</button>
      </div>
      <p class="auth-offline-note">建立空白帳號或稍後處理都不會刪除舊資料。</p>
    </main>
  `);

  qs("[data-legacy-merge]", root)?.addEventListener("click", async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    button.textContent = "正在安全匯入…";
    try {
      await migrateLegacyData({
        repository: runtime.repository,
        localDatabase: runtime.local,
        inspection,
      });
      await runtime.local.putMetadata("legacyDecision", {
        decision: "merged",
        checksum: inspection.checksum,
        at: new Date().toISOString(),
      });
      onComplete?.();
    } catch {
      button.disabled = false;
      button.textContent = "合併至我的帳號";
      const note = document.createElement("p");
      note.className = "field-error";
      note.setAttribute("role", "alert");
      note.textContent = "舊資料尚未匯入，原始內容仍安全保留。請稍後重試。";
      button.after(note);
    }
  });

  qs("[data-legacy-empty]", root)?.addEventListener("click", async () => {
    await runtime.local.putMetadata("legacyDecision", {
      decision: "empty",
      checksum: inspection.checksum,
      at: new Date().toISOString(),
    });
    onComplete?.();
  });
  qs("[data-legacy-later]", root)?.addEventListener("click", async () => {
    await runtime.local.putMetadata("legacyDecision", {
      decision: "later",
      checksum: inspection.checksum,
      at: new Date().toISOString(),
    });
    onComplete?.();
  });
}
