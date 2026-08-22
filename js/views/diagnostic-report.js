import { showToast } from "../components/feedback.js";
import { icon } from "../components/icons.js";
import { reportIssue } from "../diagnostics/diagnostics.js";
import { openConfirm } from "../modals/sheet.js";
import { navigate, previousRoute, setNavigationGuard } from "../router.js";
import { html, qs, qsa, raw, setHTML } from "../utils/dom.js";

function routeLabel(route) {
  if (route?.startsWith("#/assignments/")) return "作業";
  if (route?.startsWith("#/assignments")) return "作業列表";
  if (route?.startsWith("#/courses/")) return "課程";
  if (route?.startsWith("#/courses")) return "課程列表";
  if (route?.startsWith("#/quick-paste")) return "快速貼上作業";
  if (route?.startsWith("#/settings")) return "設定";
  if (route?.startsWith("#/diagnostics")) return "問題中心";
  return "首頁";
}

function setBeforeUnload(enabled) {
  if (enabled) window.addEventListener("beforeunload", beforeUnload);
  else window.removeEventListener("beforeunload", beforeUnload);
}

function beforeUnload(event) {
  event.preventDefault();
  event.returnValue = true;
}

export function renderDiagnosticReport(root) {
  const returnTo = previousRoute() || "#/diagnostics";
  let dirty = false;
  let submitting = false;
  const cleanup = () => {
    setNavigationGuard(null);
    setBeforeUnload(false);
  };
  const requestLeave = (proceed) => {
    if (!dirty) {
      cleanup();
      proceed();
      return;
    }
    openConfirm({
      title: "放棄尚未儲存的問題內容？",
      message: "目前填寫的問題描述不會保留。",
      confirmLabel: "放棄內容",
      danger: true,
      cancelLabel: "繼續填寫",
      onConfirm: () => {
        dirty = false;
        cleanup();
        proceed();
      },
    });
  };

  setHTML(root, html`
    <div class="page editor-page diagnostic-report-page">
      <header class="editor-header">
        <button class="icon-button" type="button" data-action="back" data-fallback="/diagnostics" aria-label="返回">
          ${raw(icon("back"))}
        </button>
        <h1>回報其他問題</h1>
        <button class="text-button" type="submit" form="diagnostic-report-form" data-report-save>儲存</button>
      </header>

      <div class="quick-paste-intro">
        <span class="eyebrow">只保存在這台裝置</span>
        <h2>告訴 Flowday 哪裡不順</h2>
        <p>不會傳送到伺服器，也不會自動讀取公告、剪貼簿或完整本機資料。</p>
      </div>

      <form id="diagnostic-report-form" class="editor-form diagnostic-report-form" novalidate>
        <div class="field" data-field="location">
          <label for="diagnostic-location">發生位置</label>
          <input id="diagnostic-location" name="location" value="${routeLabel(returnTo)}" maxlength="80" required />
          <span class="field-error" data-error="location"></span>
        </div>
        <div class="field" data-field="intent">
          <label for="diagnostic-intent">你原本想做什麼？</label>
          <textarea id="diagnostic-intent" name="intent" maxlength="300" class="textarea-medium" required></textarea>
          <div class="textarea-meta"><span data-count-for="intent">0 / 300</span></div>
          <span class="field-error" data-error="intent"></span>
        </div>
        <div class="field" data-field="happened">
          <label for="diagnostic-happened">發生了什麼？</label>
          <textarea id="diagnostic-happened" name="happened" maxlength="500" class="textarea-large" required></textarea>
          <div class="textarea-meta"><span data-count-for="happened">0 / 500</span></div>
          <span class="field-error" data-error="happened"></span>
        </div>
        <div class="field">
          <label for="diagnostic-notes">備註（選填）</label>
          <textarea id="diagnostic-notes" name="notes" maxlength="1000" class="textarea-medium"></textarea>
          <div class="textarea-meta"><span data-count-for="notes">0 / 1000</span></div>
        </div>
        <label class="settings-row diagnostic-consent-row">
          <span>
            <strong>複製時附上診斷資訊</strong>
            <small>只包含版本、Route、顯示模式、畫面尺寸與安全錯誤摘要。</small>
          </span>
          <span class="switch">
            <input type="checkbox" name="includeDiagnostics" aria-label="複製時附上診斷資訊" />
            <span class="switch-track"></span>
          </span>
        </label>
      </form>
    </div>
  `);

  const form = qs("#diagnostic-report-form", root);
  const saveButton = qs("[data-report-save]", root);
  setNavigationGuard(requestLeave);
  form.addEventListener("input", (event) => {
    if (!dirty) {
      dirty = true;
      setBeforeUnload(true);
    }
    const target = event.target;
    const counter = target.name ? qs(`[data-count-for="${target.name}"]`, form) : null;
    if (counter) counter.textContent = `${target.value.length} / ${target.maxLength}`;
    const field = target.closest("[data-field]");
    field?.classList.remove("has-error");
    const error = field?.querySelector(".field-error");
    if (error) error.textContent = "";
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (submitting) return;
    qsa("[data-error]", form).forEach((element) => {
      element.textContent = "";
    });
    const values = Object.fromEntries(new FormData(form).entries());
    const errors = {};
    if (!String(values.location || "").trim()) errors.location = "請填寫發生位置";
    if (!String(values.intent || "").trim()) errors.intent = "請說明原本想做的操作";
    if (!String(values.happened || "").trim()) errors.happened = "請說明實際發生的情況";
    if (Object.keys(errors).length) {
      Object.entries(errors).forEach(([name, message]) => {
        const field = qs(`[data-field="${name}"]`, form);
        field?.classList.add("has-error");
        qs(`[data-error="${name}"]`, form).textContent = message;
      });
      qs(`[name="${Object.keys(errors)[0]}"]`, form)?.focus();
      return;
    }

    submitting = true;
    saveButton.disabled = true;
    const issue = reportIssue({
      type: "user-report",
      title: `${String(values.location).trim()}發生操作問題`,
      location: String(values.location).trim(),
      blockedAction: String(values.intent).trim(),
      description: String(values.happened).trim(),
      reason: "目前尚未確認原因，需要進一步檢查",
      recommendation: "保留這份問題資訊，回到原頁面後重試或查看技術資訊。",
      userNotes: String(values.notes || "").trim(),
      includeDiagnostics: values.includeDiagnostics === "on",
      source: "user",
      reproductionSteps: [String(values.intent).trim(), String(values.happened).trim()],
      route: returnTo,
    });
    if (!issue) {
      submitting = false;
      saveButton.disabled = false;
      showToast("問題內容暫時無法儲存，請保留文字後再試一次");
      return;
    }
    dirty = false;
    cleanup();
    showToast("問題已保存在這台裝置");
    navigate(`/diagnostics/${issue.id}`, { replace: true, bypassGuard: true });
  });
}
