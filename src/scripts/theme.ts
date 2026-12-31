// Light/dark theme. With no saved choice the site follows the system setting;
// once the visitor uses the toggle, their choice is saved and applied as
// data-theme on <html> (Base.astro applies it before first paint).
export type Theme = 'light' | 'dark';

const KEY = 'theme';
const systemDark = matchMedia('(prefers-color-scheme: dark)');

export function currentTheme(): Theme {
  const chosen = document.documentElement.dataset.theme;
  if (chosen === 'light' || chosen === 'dark') return chosen;
  return systemDark.matches ? 'dark' : 'light';
}

export function setTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    // Storage can be blocked by the browser. The theme then only applies to this page.
  }
  notify();
}

const listeners = new Set<(theme: Theme) => void>();

/** Calls `listener` whenever the effective theme changes (toggle or system). */
export function onThemeChange(listener: (theme: Theme) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function notify() {
  const theme = currentTheme();
  for (const listener of listeners) listener(theme);
}

systemDark.addEventListener('change', () => {
  if (!document.documentElement.dataset.theme) notify();
});
