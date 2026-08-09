const escapedCharacters = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#039;",
};

export function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => escapedCharacters[character]);
}

export function raw(value) {
  return { __safeHTML: String(value ?? "") };
}

function serialize(value) {
  if (Array.isArray(value)) {
    return value.map(serialize).join("");
  }

  if (value && typeof value === "object" && "__safeHTML" in value) {
    return value.__safeHTML;
  }

  return escapeHTML(value);
}

export function html(strings, ...values) {
  return strings.reduce((output, part, index) => {
    const value = index < values.length ? serialize(values[index]) : "";
    return `${output}${part}${value}`;
  }, "");
}

export function setHTML(element, markup) {
  element.replaceChildren();
  const template = document.createElement("template");
  template.innerHTML = markup;
  element.append(template.content.cloneNode(true));
}

export function qs(selector, root = document) {
  return root.querySelector(selector);
}

export function qsa(selector, root = document) {
  return [...root.querySelectorAll(selector)];
}

export function uid(prefix = "item") {
  const token = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  return `${prefix}-${token}`;
}

export function safeExternalUrl(value) {
  const candidate = String(value ?? "").trim();
  if (!candidate) return "";
  try {
    const url = new URL(candidate);
    return ["http:", "https:"].includes(url.protocol) ? url.href : "";
  } catch {
    return "";
  }
}
