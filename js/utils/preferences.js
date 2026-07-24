const STORAGE_KEY = "flowday.preferences.v1";
const THEMES = new Set(["auto", "light", "dark"]);

function normalizeName(value) {
  return String(value ?? "").trim().replace(/\s+/g, " ").slice(0, 20);
}

export function normalizePreferences(value = {}) {
  return {
    displayName: normalizeName(value.displayName),
    greetingEnabled: value.greetingEnabled !== false,
    theme: THEMES.has(value.theme) ? value.theme : "auto",
  };
}

export function loadPreferences() {
  if (typeof window === "undefined") return {};
  try {
    const serialized = window.localStorage.getItem(STORAGE_KEY);
    if (!serialized) return {};
    const stored = JSON.parse(serialized);
    return normalizePreferences(stored);
  } catch {
    return {};
  }
}

export function savePreferences(value) {
  const normalized = normalizePreferences(value);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
    } catch {
      // 偏好儲存失敗不應阻斷主要工作流程。
    }
  }
  return normalized;
}

export const preferencesStorageKey = STORAGE_KEY;
