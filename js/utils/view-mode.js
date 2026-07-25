function nextFrame(callback) {
  if (typeof requestAnimationFrame === "function") {
    requestAnimationFrame(callback);
    return;
  }
  callback();
}

export function captureVisibleAnchor(root, selector, dataKey) {
  if (!root) return null;
  const elements = [...root.querySelectorAll(selector)];
  const element = elements.find((candidate) => candidate.getBoundingClientRect().bottom > 0)
    ?? elements[0];
  const id = element?.dataset?.[dataKey];
  if (!element || !id) return null;
  return {
    id,
    offset: element.getBoundingClientRect().top,
  };
}

export function restoreVisibleAnchor(root, selector, dataKey, anchor) {
  if (!root || !anchor) return;
  nextFrame(() => {
    const element = [...root.querySelectorAll(selector)]
      .find((candidate) => candidate.dataset?.[dataKey] === anchor.id);
    if (!element || typeof globalThis.window?.scrollBy !== "function") return;
    const difference = element.getBoundingClientRect().top - anchor.offset;
    if (Math.abs(difference) < 1) return;
    globalThis.window.scrollBy({ top: difference, left: 0, behavior: "auto" });
  });
}
