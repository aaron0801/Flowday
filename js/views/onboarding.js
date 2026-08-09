import { migrateLegacyData } from "../data/legacy-migration.js";
import { installDemoData } from "../data/demo-seed.js";
import { migrateSchema3EntitiesFromRuntime } from "../platform/runtime.js";
import { html, qs, raw, setHTML } from "../utils/dom.js";

function existingTaskData(runtime) {
  return runtime.repository.list("courses").length
    + runtime.repository.list("assignments").length;
}

async function saveFirstUsePreferences(runtime, {
  displayName,
  dataChoice,
}) {
  const existing = runtime.repository.list("user_preferences", { includeDeleted: true })[0];
  const values = {
    ...(existing?.values ?? {}),
    displayName: String(displayName ?? "").trim().slice(0, 20),
    onboardingComplete: true,
    demoDataChoice: dataChoice,
  };
  await runtime.repository.mutate("user_preferences", {
    ...existing,
    id: existing?.id || crypto.randomUUID(),
    values,
  }, {
    baseRevision: existing?.revision ?? 0,
  });
  await runtime.local.putMetadata("onboardingComplete", {
    completedAt: new Date().toISOString(),
    dataChoice,
  });
}

export async function needsFirstUseOnboarding(runtime) {
  const local = await runtime?.local?.getMetadata("onboardingComplete");
  const cloudPreference = runtime?.repository
    ?.list("user_preferences")
    ?.[0]?.values?.onboardingComplete;
  return local?.completedAt == null && cloudPreference !== true;
}

export async function installFirstUseDemoData(runtime) {
  if (!runtime?.repository || !runtime?.local) {
    throw new Error("Flowday 尚未準備好，無法載入示範資料");
  }
  const seed = await installDemoData(runtime.repository);
  const migration = await migrateSchema3EntitiesFromRuntime(runtime);
  if (!migration.ok) {
    const error = new Error("示範資料已安全保留，但尚未完成統一資料整理");
    error.cause = migration.error ?? migration.verification ?? migration;
    throw error;
  }
  return { seed, migration };
}

function renderProfileSetup(root, {
  runtime,
  onComplete,
}) {
  const hasExistingData = existingTaskData(runtime) > 0;
  const accountName = runtime.authState?.user?.user_metadata?.full_name
    ?? runtime.repository.list("user_preferences")[0]?.values?.displayName
    ?? "";
  setHTML(root, html`
    <main class="page onboarding-page" aria-labelledby="first-use-title">
      <header class="onboarding-header">
        <p class="eyebrow">第一次使用</p>
        <h1 id="first-use-title">設定你的 Flowday</h1>
        <p>稱呼只用於首頁問候；之後可在個人化設定修改。</p>
      </header>
      <form data-first-use-form>
        <label class="settings-field onboarding-name">
          <span>你希望 Flowday 怎麼稱呼你？</span>
          <input
            name="displayName"
            value="${accountName}"
            maxlength="20"
            autocomplete="name"
            inputmode="text"
          />
        </label>
        <fieldset class="onboarding-data-choice">
          <legend>開始方式</legend>
          ${hasExistingData
            ? raw(html`
                <div class="onboarding-choice is-selected">
                  <strong>繼續使用目前資料</strong>
                  <span>這個帳號已有課程或作業，不會再加入示範內容。</span>
                </div>
                <input type="hidden" name="dataChoice" value="existing" />
              `)
            : raw(html`
                <label class="onboarding-choice">
                  <input type="radio" name="dataChoice" value="empty" checked />
                  <span><strong>建立空白帳號</strong><small>從自己的課程與作業開始。</small></span>
                </label>
                <label class="onboarding-choice">
                  <input type="radio" name="dataChoice" value="demo" />
                  <span><strong>載入示範資料</strong><small>加入可隨時刪除的示範課程與作業。</small></span>
                </label>
              `)}
        </fieldset>
        <p class="field-error" role="alert" data-first-use-error hidden></p>
        <button class="button primary full" type="submit" data-first-use-submit>進入 Flowday</button>
      </form>
      <p class="auth-offline-note">刪除全部資料後，Flowday 不會自動重新產生示範資料。</p>
    </main>
  `);
  qs("[name='displayName']", root)?.focus({ preventScroll: true });
  qs("[data-first-use-form]", root).addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const submit = qs("[data-first-use-submit]", form);
    const error = qs("[data-first-use-error]", form);
    const data = new FormData(form);
    const dataChoice = String(data.get("dataChoice") || (hasExistingData ? "existing" : "empty"));
    submit.disabled = true;
    submit.textContent = dataChoice === "demo" ? "正在安全載入示範資料…" : "正在準備 Flowday…";
    error.hidden = true;
    try {
      if (dataChoice === "demo") await installFirstUseDemoData(runtime);
      await saveFirstUsePreferences(runtime, {
        displayName: data.get("displayName"),
        dataChoice,
      });
      onComplete?.();
    } catch {
      submit.disabled = false;
      submit.textContent = "進入 Flowday";
      error.textContent = "設定尚未完成，既有資料沒有被刪除。請再試一次。";
      error.hidden = false;
    }
  });
}

export function renderOnboarding(root, {
  runtime,
  onComplete,
  skipLegacy = false,
} = {}) {
  const inspection = runtime?.legacy;
  const renderProfile = () => renderProfileSetup(root, { runtime, onComplete });
  if (skipLegacy || !inspection?.hasData) {
    renderProfile();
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
      renderProfile();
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
    renderProfile();
  });
  qs("[data-legacy-later]", root)?.addEventListener("click", async () => {
    await runtime.local.putMetadata("legacyDecision", {
      decision: "later",
      checksum: inspection.checksum,
      at: new Date().toISOString(),
    });
    renderProfile();
  });
}

export const renderLegacyOnboarding = renderOnboarding;
