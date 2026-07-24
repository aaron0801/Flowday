export function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  const dark = theme === "dark" || (theme === "auto" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  const meta = document.querySelector('meta[name="theme-color"]:not([media])');
  if (meta) meta.content = dark ? "#000000" : "#F5F5F7";
}
