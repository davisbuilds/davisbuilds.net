export type Theme = 'light' | 'dark';

export const prefersDark = matchMedia('(prefers-color-scheme: dark)');

export function effectiveTheme(): Theme {
  const set = document.documentElement.getAttribute('data-theme');
  if (set === 'light' || set === 'dark') return set;
  return prefersDark.matches ? 'dark' : 'light';
}
