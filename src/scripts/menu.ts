import { effectiveTheme } from './theme-state';

const menu = document.querySelector<HTMLDetailsElement>('[data-menu]');
if (menu) {
  const summary = menu.querySelector('summary')!;
  const panel = menu.querySelector<HTMLElement>('.menu-panel')!;
  const links = [...menu.querySelectorAll<HTMLAnchorElement>('.menu-link')];
  const gear = menu.querySelector<HTMLElement>('[data-menu-gear]')!;
  const peek = menu.querySelector<HTMLAnchorElement>('[data-menu-peek]')!;
  const caption = peek.querySelector<HTMLElement>('.menu-cap')!;
  const compact = matchMedia('(max-width: 760px)');
  const current = Math.max(0, links.findIndex((a) => a.hasAttribute('aria-current')));
  const here = (a: HTMLAnchorElement) => a.pathname === location.pathname;
  const shots = links.map(() => Object.assign(new Image(), { alt: '', decoding: 'async' as const }));
  peek.querySelector('.menu-shots')!.append(...shots);
  peek.hidden = false;

  let aim = current;
  let press: { x: number; y: number; swept: boolean } | null = null;
  let swallowClick = false;

  function loadShots() {
    const kind = `${effectiveTheme()}-${compact.matches ? 'phone' : 'desktop'}`;
    shots.forEach((shot, i) => {
      const src = `/menu/${links[i].dataset.page}-${kind}.webp`;
      if (shot.getAttribute('src') === src) return;
      shot.src = src;
    });
  }

  function point(i: number, at = i) {
    aim = i;
    panel.style.setProperty('--aim', at.toFixed(3));
    links.forEach((a, k) => a.classList.toggle('on', k === i));
    shots.forEach((shot, k) => shot.classList.toggle('on', k === i));
    peek.href = links[i].href;
    caption.textContent = here(links[i]) ? 'You are here' : `Open ${links[i].textContent} →`;
  }

  function close(refocus = false) {
    if (!menu!.open) return;
    menu!.open = false;
    if (refocus) summary.focus();
  }

  function go(a: HTMLAnchorElement) {
    if (here(a)) close();
    else a.click();
  }

  function rowAt(e: PointerEvent): number | null {
    const box = panel.getBoundingClientRect();
    const first = links[0].getBoundingClientRect();
    const last = links[links.length - 1].getBoundingClientRect();
    const right = compact.matches ? box.right : peek.getBoundingClientRect().left;
    if (e.clientX < box.left - 60 || e.clientX > right || e.clientY < first.top || e.clientY > last.bottom) return null;
    const top = first.top + first.height / 2;
    const row = (last.top + last.height / 2 - top) / (links.length - 1);
    return Math.max(0, Math.min(links.length - 1, (e.clientY - top) / row));
  }

  function aimAt(e: PointerEvent): boolean {
    const row = rowAt(e);
    if (row === null) return false;
    point(Math.round(row), row);
    return true;
  }

  const onGear = (e: PointerEvent) => {
    const g = gear.getBoundingClientRect();
    return Math.hypot(e.clientX - g.left - g.width / 2, e.clientY - g.top - g.height / 2) < g.width / 2;
  };

  menu.addEventListener('toggle', () => {
    if (!menu.open) return;
    loadShots();
    const focused = links.findIndex((a) => a === document.activeElement);
    if (!press?.swept) point(focused < 0 ? current : focused);
  });

  summary.addEventListener('pointerdown', (e) => {
    swallowClick = false;
    if (e.button !== 0 || menu.open) return;
    summary.setPointerCapture(e.pointerId);
    press = { x: e.clientX, y: e.clientY, swept: false };
    swallowClick = true;
    menu.open = true;
  });
  summary.addEventListener('pointermove', (e) => {
    if (!press) return;
    press.swept ||= Math.hypot(e.clientX - press.x, e.clientY - press.y) > 14;
    if (press.swept) aimAt(e);
  });
  summary.addEventListener('pointerup', (e) => {
    const swept = press?.swept;
    press = null;
    if (!swept) return;
    if (!onGear(e) && aimAt(e)) go(links[aim]);
    else close();
  });
  summary.addEventListener('pointercancel', () => {
    press = null;
    close();
  });
  summary.addEventListener('click', (e) => {
    if (swallowClick && e.detail !== 0) e.preventDefault();
    swallowClick = false;
  });

  panel.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse' && !press) aimAt(e);
  });
  links.forEach((a, i) => {
    a.addEventListener('focus', () => point(i));
    a.addEventListener('click', (e) => {
      if (!here(a) || e.metaKey || e.ctrlKey || e.shiftKey) return;
      e.preventDefault();
      close(true);
    });
  });
  peek.addEventListener('click', (e) => {
    if (!here(links[aim])) return;
    e.preventDefault();
    close();
  });
  gear.addEventListener('click', () => close());

  menu.addEventListener('keydown', (e) => {
    if (!menu.open) return;
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    const to = e.key === 'Home' ? 0 : e.key === 'End' ? links.length - 1 : step && (aim + step + links.length) % links.length;
    if (to === undefined) return;
    e.preventDefault();
    links[to].focus();
  });
  document.addEventListener('focusin', (e) => {
    if (e.target instanceof Node && !menu.contains(e.target)) close();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') close(true);
  });
  document.addEventListener('pointerdown', (e) => {
    if (!(e.target instanceof Node && menu.contains(e.target))) close();
  });
  addEventListener('pagehide', () => close());
}
