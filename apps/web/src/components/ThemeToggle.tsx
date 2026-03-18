import { useState, useEffect } from 'react';
import { getTheme, toggleTheme, type Theme } from '../theme/theme';

const SunIcon = () => (
  <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="10" cy="10" r="4" />
    <line x1="10" y1="1" x2="10" y2="3" />
    <line x1="10" y1="17" x2="10" y2="19" />
    <line x1="3.34" y1="3.34" x2="4.75" y2="4.75" />
    <line x1="15.25" y1="15.25" x2="16.66" y2="16.66" />
    <line x1="1" y1="10" x2="3" y2="10" />
    <line x1="17" y1="10" x2="19" y2="10" />
    <line x1="3.34" y1="16.66" x2="4.75" y2="15.25" />
    <line x1="15.25" y1="4.75" x2="16.66" y2="3.34" />
  </svg>
);

const MoonIcon = () => (
  <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M17.39 12.68A8 8 0 0 1 7.32 2.61a8.07 8.07 0 0 0-1.32.84A8 8 0 1 0 16.55 14a8.07 8.07 0 0 0 .84-1.32z" />
  </svg>
);

export function ThemeToggle() {
  const [theme, setThemeState] = useState<Theme>(getTheme());

  useEffect(() => {
    setThemeState(getTheme());
  }, []);

  const handleToggle = () => {
    const next = toggleTheme();
    setThemeState(next);
  };

  return (
    <button
      className="btn btn--outline btn--sm"
      onClick={handleToggle}
      aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`}
      title={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`}
    >
      {theme === 'light' ? <MoonIcon /> : <SunIcon />}
    </button>
  );
}
