export type Theme = "dark" | "light" | "system";
const KEY = "kalpulse-theme";
const phone = window.matchMedia("(prefers-color-scheme: light)");

export function getTheme(): Theme {
  try {
    const saved = localStorage.getItem(KEY);
    return saved === "light" || saved === "system" ? saved : "dark";
  } catch {
    return "dark";
  }
}

function apply() {
  const theme = getTheme();
  document.documentElement.dataset.theme = theme === "system" ? (phone.matches ? "light" : "dark") : theme;
}

export function setTheme(theme: Theme) {
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    // Private browsing. The choice lasts until the app closes.
  }
  apply();
}

export function startTheme() {
  apply();
  phone.addEventListener("change", apply);
}

/** Sheets move up by the height of the keyboard, which Safari lays over the page. */
export function watchKeyboard() {
  const view = window.visualViewport;
  if (!view) return;
  const update = () => {
    const covered = Math.max(0, window.innerHeight - view.height - view.offsetTop);
    const open = covered > 120;
    document.documentElement.style.setProperty("--kb", open ? `${covered}px` : "0px");
    document.documentElement.classList.toggle("kb-open", open);
  };
  view.addEventListener("resize", update);
  view.addEventListener("scroll", update);
}
