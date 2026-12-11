const group = document.querySelector<HTMLElement>('[data-filters]');
const rows = document.querySelectorAll<HTMLElement>('#reg-all > .essay-card');
const empty = document.getElementById('reg-empty');

if (group && empty) {
  const buttons = group.querySelectorAll<HTMLButtonElement>('[data-filter]');
  group.hidden = false;
  buttons.forEach((btn) =>
    btn.addEventListener('click', () => {
      const f = btn.dataset.filter;
      buttons.forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
      let shown = 0;
      rows.forEach((card) => {
        const on = f === 'all' || card.dataset.status === f;
        card.hidden = !on;
        if (on) shown += 1;
      });
      empty.hidden = shown > 0;
    }),
  );
}

export {};
