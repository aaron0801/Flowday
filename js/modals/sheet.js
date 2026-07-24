import { hydrateIcons, icon } from "../components/icons.js";
import { html, qs, raw, setHTML } from "../utils/dom.js";

let activeSheet = null;
let previousFocus = null;

function focusFirst(sheet) {
  const target = sheet.querySelector("[autofocus], input, select, textarea, button");
  target?.focus({ preventScroll: true });
}

export function openSheet({ title, body, footer = "", onRequestClose = null, className = "" }) {
  closeSheet(true);
  const root = qs("#sheet-root");
  previousFocus = document.activeElement;
  setHTML(
    root,
    html`
      <div class="sheet-layer" role="presentation">
        <button class="sheet-backdrop" type="button" data-sheet-close aria-label="關閉"></button>
        <section class="sheet ${className}" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
          <div class="sheet-handle" aria-hidden="true"></div>
          <header class="sheet-header">
            <button class="icon-button" type="button" data-sheet-close aria-label="關閉">
              ${raw(icon("close"))}
            </button>
            <h2 id="sheet-title">${title}</h2>
            <span></span>
          </header>
          <div class="sheet-body">${raw(body)}</div>
          ${footer ? raw(`<footer class="sheet-footer">${footer}</footer>`) : ""}
        </section>
      </div>
    `,
  );

  document.body.classList.add("is-sheet-open");
  activeSheet = { root, onRequestClose };
  hydrateIcons(root);

  root.querySelectorAll("[data-sheet-close]").forEach((button) => {
    button.addEventListener("click", () => requestCloseSheet());
  });

  root.addEventListener("keydown", trapKeyboard);
  requestAnimationFrame(() => focusFirst(qs(".sheet", root)));
  return qs(".sheet", root);
}

function trapKeyboard(event) {
  if (event.key === "Escape") {
    event.preventDefault();
    requestCloseSheet();
    return;
  }

  if (event.key !== "Tab") return;
  const focusable = [...activeSheet.root.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href]')];
  if (!focusable.length) return;
  const first = focusable[0];
  const last = focusable.at(-1);

  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

export function requestCloseSheet() {
  if (activeSheet?.onRequestClose) {
    activeSheet.onRequestClose();
    return;
  }
  closeSheet();
}

export function closeSheet(silent = false) {
  if (!activeSheet) return;
  const { root } = activeSheet;
  activeSheet = null;
  root.replaceChildren();
  document.body.classList.remove("is-sheet-open");
  if (!silent) previousFocus?.focus?.({ preventScroll: true });
  previousFocus = null;
}

export function openConfirm({
  title,
  message,
  confirmLabel,
  onConfirm,
  danger = false,
  cancelLabel = "取消",
  onCancel = null,
}) {
  const sheet = openSheet({
    title: "確認操作",
    body: html`
      <div class="confirm-copy">
        <h3>${title}</h3>
        <p>${message}</p>
      </div>
    `,
    footer: html`
      <button class="button secondary" type="button" data-confirm-cancel>${cancelLabel}</button>
      <button class="button ${danger ? "danger" : "primary"}" type="button" data-confirm-ok>${confirmLabel}</button>
    `,
  });

  qs("[data-confirm-cancel]", sheet.parentElement).addEventListener("click", () => {
    closeSheet();
    onCancel?.();
  });
  qs("[data-confirm-ok]", sheet.parentElement).addEventListener("click", () => {
    closeSheet();
    onConfirm();
  });
}
