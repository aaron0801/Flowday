import { html, qs, raw, setHTML } from "../utils/dom.js";

let toastTimer = null;

export function showToast(message, { actionLabel = "", onAction = null, duration = 3000 } = {}) {
  const root = qs("#toast-root");
  clearTimeout(toastTimer);
  setHTML(
    root,
    html`
      <div class="toast" role="status">
        <span>${message}</span>
        ${actionLabel ? raw(html`<button type="button" data-toast-action>${actionLabel}</button>`) : ""}
      </div>
    `,
  );

  if (actionLabel) {
    qs("[data-toast-action]", root).addEventListener("click", () => {
      clearToast();
      onAction?.();
    });
  }

  toastTimer = window.setTimeout(clearToast, duration);
}

export function showIssueToast(issue, { actionLabel = "", onAction = null } = {}) {
  if (!issue) return;
  showToast(`${issue.title}。${issue.recommendation}`, {
    actionLabel,
    onAction,
    duration: 5600,
  });
}

export function clearToast() {
  clearTimeout(toastTimer);
  toastTimer = null;
  qs("#toast-root")?.replaceChildren();
}
