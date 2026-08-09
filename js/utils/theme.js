import { configureDatePreferences } from "./date.js";

let activeTheme = "auto";
let systemColorScheme = null;

function updateThemeColor() {
  const dark = activeTheme === "dark"
    || (activeTheme === "auto" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  const meta = document.querySelector('meta[name="theme-color"]:not([media])');
  if (meta) meta.content = dark ? "#0B0B0C" : "#F5F5F7";
}

function watchSystemColorScheme() {
  if (systemColorScheme || typeof window.matchMedia !== "function") return;
  systemColorScheme = window.matchMedia("(prefers-color-scheme: dark)");
  const onChange = () => {
    if (activeTheme === "auto") updateThemeColor();
  };
  if (typeof systemColorScheme.addEventListener === "function") {
    systemColorScheme.addEventListener("change", onChange);
  } else {
    systemColorScheme.addListener?.(onChange);
  }
}

export function applyTheme(theme) {
  activeTheme = ["auto", "light", "dark"].includes(theme) ? theme : "auto";
  document.documentElement.dataset.theme = activeTheme;
  watchSystemColorScheme();
  updateThemeColor();
}

export function applyDisplayPreferences(preferences = {}) {
  applyTheme(preferences.theme ?? "auto");
  const root = document.documentElement;
  root.dataset.fontSize = ["standard", "large", "extra-large"].includes(preferences.fontSize)
    ? preferences.fontSize
    : "standard";
  root.dataset.reduceMotion = preferences.reduceMotion === true ? "true" : "false";
  root.dataset.courseColorMode = ["standard", "high-contrast", "monochrome"].includes(preferences.courseColorMode)
    ? preferences.courseColorMode
    : "standard";
  configureDatePreferences(preferences);
}
