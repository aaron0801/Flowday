let resizeTimer = null;

function updateViewportHeight() {
  const viewport = window.visualViewport;
  const height = Math.round(viewport?.height ?? window.innerHeight);
  document.documentElement.style.setProperty("--visual-viewport-height", `${height}px`);
}

function keepFocusedFieldVisible() {
  const field = document.activeElement;
  if (!field?.matches("input, textarea, [contenteditable='true']")) return;
  const viewport = window.visualViewport;
  const visibleBottom = (viewport?.offsetTop ?? 0) + (viewport?.height ?? window.innerHeight);
  const rect = field.getBoundingClientRect();
  if (rect.bottom > visibleBottom - 20 || rect.top < (viewport?.offsetTop ?? 0) + 12) {
    field.scrollIntoView({ block: "center", inline: "nearest", behavior: "auto" });
  }
}

function scheduleViewportUpdate() {
  window.clearTimeout(resizeTimer);
  resizeTimer = window.setTimeout(() => {
    updateViewportHeight();
    keepFocusedFieldVisible();
  }, 90);
}

export function initViewportSupport() {
  const standalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    window.navigator.standalone === true;
  document.documentElement.classList.toggle("is-standalone", standalone);
  updateViewportHeight();

  window.visualViewport?.addEventListener("resize", scheduleViewportUpdate, { passive: true });
  window.addEventListener("orientationchange", scheduleViewportUpdate, { passive: true });
  document.addEventListener("focusin", (event) => {
    if (!event.target.matches("input, textarea, [contenteditable='true']")) return;
    scheduleViewportUpdate();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") scheduleViewportUpdate();
  });
}
