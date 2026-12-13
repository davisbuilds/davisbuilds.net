const menu = document.querySelector<HTMLDetailsElement>('[data-menu]');
if (menu) {
  const summary = menu.querySelector('summary')!;
  const close = (refocus: boolean) => {
    if (!menu.open) return;
    menu.open = false;
    if (refocus) summary.focus();
  };
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') close(true);
  });
  document.addEventListener('pointerdown', (e) => {
    if (!(e.target instanceof Node && menu.contains(e.target))) close(false);
  });
}

export {};
