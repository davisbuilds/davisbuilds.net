import { effectiveTheme, prefersDark, type Theme } from './theme-state';

const btn = document.getElementById('theme-btn');

function label() {
  const text = `Switch to ${effectiveTheme() === 'dark' ? 'light' : 'dark'} mode`;
  btn?.setAttribute('aria-label', text);
  btn?.setAttribute('title', text);
}

label();
prefersDark.addEventListener('change', label);
btn?.addEventListener('click', () => {
  const next: Theme = effectiveTheme() === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  try {
    localStorage.setItem('dg-theme', next);
  } catch {}
  label();
});
