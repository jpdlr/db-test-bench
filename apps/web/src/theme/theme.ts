export type Theme = 'light' | 'dark';

function getHtmlElement(): HTMLElement {
  return document.documentElement;
}

function getStorage(): Pick<Storage, 'getItem' | 'setItem'> | null {
  const storage = globalThis.localStorage;
  if (
    storage &&
    typeof storage.getItem === 'function' &&
    typeof storage.setItem === 'function'
  ) {
    return storage;
  }

  return null;
}

export function getTheme(): Theme {
  const stored = getStorage()?.getItem('db-test-bench-theme');
  if (stored === 'light' || stored === 'dark') return stored;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function setTheme(theme: Theme): void {
  getStorage()?.setItem('db-test-bench-theme', theme);
  getHtmlElement().setAttribute('data-theme', theme);
}

export function toggleTheme(): Theme {
  const next = getTheme() === 'light' ? 'dark' : 'light';
  setTheme(next);
  return next;
}

export function initTheme(): void {
  setTheme(getTheme());
}
