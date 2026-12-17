import { brandMark } from './brand-mark';

const oled = document.querySelector<HTMLElement>('[data-oled-unit]');
if (oled) {
  const tabs = [...oled.querySelectorAll<HTMLButtonElement>('[data-oled-tab]')];
  const panes = [...oled.querySelectorAll<HTMLElement>('[data-oled-pane]')];
  tabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      const target = tab.dataset.oledTab;
      tabs.forEach((b) => {
        const on = b === tab;
        b.classList.toggle('on', on);
        b.setAttribute('aria-selected', String(on));
      });
      panes.forEach((p) => {
        p.hidden = p.dataset.oledPane !== target;
      });
    });
  });
}

const bay = document.querySelector<HTMLElement>('[data-cartridge-bay]');
if (bay) {
  const tabs = [...bay.querySelectorAll<HTMLButtonElement>('[data-cart-tab]')];
  const vps = [...bay.querySelectorAll<HTMLElement>('[data-vp]')];
  const descs = [...bay.querySelectorAll<HTMLElement>('[data-cart-desc]')];
  tabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      const idx = tab.dataset.cartTab;
      tabs.forEach((b) => b.setAttribute('aria-selected', String(b === tab)));
      vps.forEach((v) => { v.hidden = v.dataset.vp !== idx; });
      descs.forEach((d) => { d.hidden = d.dataset.cartDesc !== idx; });
    });
  });
}

const patchbay = document.querySelector<HTMLElement>('[data-patchbay]');
if (patchbay) {
  const pads = [...patchbay.querySelectorAll<HTMLButtonElement>('[data-pad-name]')];
  const spec = patchbay.querySelector<HTMLElement>('[data-pad-spec]');
  const link = patchbay.querySelector<HTMLAnchorElement>('[data-pad-link]');
  pads.forEach((pad) => {
    pad.addEventListener('click', () => {
      pads.forEach((p) => p.setAttribute('aria-pressed', String(p === pad)));
      if (spec) {
        const strong = document.createElement('strong');
        strong.textContent = pad.dataset.padName ?? '';
        spec.replaceChildren(strong, ` — ${pad.dataset.padBlurb ?? ''}`);
      }
      if (link) {
        const lang = pad.dataset.padLang ?? '';
        link.replaceChildren(...[brandMark(lang, true), `${lang} · `, brandMark('GitHub', false) ?? 'GitHub', ' ↗'].filter((n) => n !== null));
        link.href = pad.dataset.padHref ?? '/workshop/';
      }
    });
  });
}

export {};
