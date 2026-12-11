type Theme = 'light' | 'dark';

const btn = document.getElementById('theme-btn');
const prefersDark = matchMedia('(prefers-color-scheme: dark)');

function effective(): Theme {
  const set = document.documentElement.getAttribute('data-theme');
  if (set === 'light' || set === 'dark') return set;
  return prefersDark.matches ? 'dark' : 'light';
}

function label() {
  const text = `Switch to ${effective() === 'dark' ? 'light' : 'dark'} mode`;
  btn?.setAttribute('aria-label', text);
  btn?.setAttribute('title', text);
}

label();
prefersDark.addEventListener('change', label);
btn?.addEventListener('click', () => {
  const next: Theme = effective() === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  try {
    localStorage.setItem('dg-theme', next);
  } catch {}
  label();
});

export {};
