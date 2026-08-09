import { hydrateIcons, icon } from "../components/icons.js";
import { closeOverlay, openOverlay, requestCloseOverlay } from "../router.js";
import { html, qs, raw, setHTML } from "../utils/dom.js";

const layers = [];
let lockedScrollY = 0;

function focusableElements(layer) {
  return [...layer.querySelectorAll(
    'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
  )].filter((element) => (
    !element.hidden
    && element.offsetParent !== null
    && !element.matches(".sheet-backdrop")
    && !element.closest("[inert]")
  ));
}

function focusFirst(layer) {
  const target = layer.querySelector("[autofocus]") ?? focusableElements(layer)[0];
  target?.focus({ preventScroll: true });
}

function setLayerInteractive(entry, interactive) {
  if (!entry?.layer) return;
  entry.layer.inert = !interactive;
  if (interactive) entry.layer.removeAttribute("aria-hidden");
  else entry.layer.setAttribute("aria-hidden", "true");
}

function lockBackground() {
  if (layers.length !== 1) return;
  lockedScrollY = window.scrollY;
  document.body.style.position = "fixed";
  document.body.style.inset = `${-lockedScrollY}px 0 0`;
  document.body.style.width = "100%";
  document.body.classList.add("is-sheet-open");
  [qs("#app"), qs(".bottom-nav")].forEach((element) => {
    if (!element) return;
    element.inert = true;
    element.setAttribute("aria-hidden", "true");
  });
}

function unlockBackground() {
  if (layers.length) return;
  document.body.classList.remove("is-sheet-open");
  document.body.style.position = "";
  document.body.style.inset = "";
  document.body.style.width = "";
  [qs("#app"), qs(".bottom-nav")].forEach((element) => {
    if (!element) return;
    element.inert = false;
    element.removeAttribute("aria-hidden");
  });
  window.scrollTo({ top: lockedScrollY, behavior: "auto" });
}

function trapKeyboard(event) {
  const layer = event.currentTarget;
  if (event.key === "Escape") {
    event.preventDefault();
    requestCloseOverlay();
    return;
  }
  if (event.key !== "Tab") return;

  const focusable = focusableElements(layer);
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

export function openSheet({
  title,
  body,
  footer = "",
  onRequestClose = null,
  className = "",
  initialFocus = "first",
}) {
  const root = qs("#sheet-root");
  const previousFocus = document.activeElement;
  const layer = document.createElement("div");
  setHTML(
    layer,
    html`
      <div class="sheet-layer" role="presentation">
        <button class="sheet-backdrop" type="button" data-sheet-close aria-label="關閉"></button>
        <section class="sheet ${className}" role="dialog" aria-modal="true" aria-labelledby="sheet-title-${layers.length + 1}">
          <div class="sheet-handle" aria-hidden="true"></div>
          <header class="sheet-header">
            <button class="icon-button" type="button" data-sheet-close aria-label="關閉">
              ${raw(icon("close"))}
            </button>
            <h2 id="sheet-title-${layers.length + 1}" tabindex="-1">${title}</h2>
            <span aria-hidden="true"></span>
          </header>
          <div class="sheet-body">${raw(body)}</div>
          ${footer ? raw(`<footer class="sheet-footer">${footer}</footer>`) : ""}
        </section>
      </div>
    `,
  );

  const renderedLayer = layer.firstElementChild;
  root.append(renderedLayer);
  hydrateIcons(renderedLayer);

  const entry = {
    layer: renderedLayer,
    previousFocus,
    id: "",
    dismiss() {
      const index = layers.indexOf(entry);
      if (index >= 0) layers.splice(index, 1);
      renderedLayer.remove();
      unlockBackground();
      const remaining = layers.at(-1);
      if (remaining) {
        setLayerInteractive(remaining, true);
        focusFirst(qs(".sheet", remaining.layer) ?? remaining.layer);
      }
      else previousFocus?.focus?.({ preventScroll: true });
    },
  };
  setLayerInteractive(layers.at(-1), false);
  layers.push(entry);
  setLayerInteractive(entry, true);
  lockBackground();

  entry.id = openOverlay({
    dismiss: entry.dismiss,
    onRequestClose,
  });
  if (!entry.id) {
    entry.dismiss();
    throw new Error("Overlay history unavailable");
  }
  renderedLayer.dataset.overlayId = entry.id;
  renderedLayer.addEventListener("keydown", trapKeyboard);
  renderedLayer.querySelectorAll("[data-sheet-close]").forEach((button) => {
    button.addEventListener("click", () => requestCloseSheet());
  });

  requestAnimationFrame(() => {
    const sheet = qs(".sheet", renderedLayer);
    if (initialFocus === "title") qs("[id^='sheet-title-']", sheet)?.focus({ preventScroll: true });
    else focusFirst(sheet);
  });
  return qs(".sheet", renderedLayer);
}

export function requestCloseSheet() {
  return requestCloseOverlay();
}

export function closeSheet(afterClose = null) {
  return closeOverlay(afterClose);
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
      <button class="button secondary" type="button" data-confirm-cancel autofocus>${cancelLabel}</button>
      <button class="button ${danger ? "danger" : "primary"}" type="button" data-confirm-ok>${confirmLabel}</button>
    `,
  });

  qs("[data-confirm-cancel]", sheet.parentElement).addEventListener("click", () => {
    closeSheet(() => onCancel?.());
  });
  qs("[data-confirm-ok]", sheet.parentElement).addEventListener("click", () => {
    closeSheet(() => onConfirm?.());
  });
}
