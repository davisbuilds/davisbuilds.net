// WHY: Touch release also fires pointerleave, so a tap keeps its tooltip until a later tap elsewhere.
const tip = document.getElementById('plot-tip');
const wrap = tip?.parentElement;
if (tip && wrap) {
  const [title, detail] = [tip.querySelector('b')!, tip.querySelector('span')!];
  let current: SVGGElement | null = null;

  const show = (g: SVGGElement) => {
    current?.classList.remove('on');
    current = g;
    g.classList.add('on');
    title.textContent = g.dataset.title ?? '';
    detail.textContent = g.dataset.detail ?? '';
    tip.hidden = false;
    // WHY: Wrap coordinates: the wrap scrolls sideways on a narrow screen.
    const dot = g.querySelector('.dot')!.getBoundingClientRect();
    const box = wrap.getBoundingClientRect();
    const cx = dot.left + dot.width / 2 - box.left - wrap.clientLeft + wrap.scrollLeft;
    const top = dot.top - box.top - wrap.clientTop + wrap.scrollTop;
    const lo = wrap.scrollLeft + 4, hi = wrap.scrollLeft + wrap.clientWidth - tip.offsetWidth - 4;
    tip.style.left = `${Math.max(lo, Math.min(hi, cx - tip.offsetWidth / 2))}px`;
    const above = top - tip.offsetHeight - 8;
    tip.style.top = `${above >= wrap.scrollTop ? above : top + dot.height + 8}px`;
  };
  const hide = () => {
    current?.classList.remove('on');
    current = null;
    tip.hidden = true;
  };

  let pointer = '';
  wrap.querySelectorAll<SVGAElement>('#plot a').forEach((a) => {
    const g = a.querySelector<SVGGElement>('.pt')!;
    g.addEventListener('pointerenter', (e) => {
      if (e.pointerType === 'mouse') show(g);
    });
    g.addEventListener('pointerleave', (e) => {
      if (e.pointerType === 'mouse') hide();
    });
    a.addEventListener('focus', () => {
      if (!pointer) show(g);
    });
    a.addEventListener('blur', () => {
      if (current === g && !pointer) hide();
    });
    // WHY: A touch has no hover, so the first tap on a point shows its tooltip and a second tap opens it.
    a.addEventListener('click', (e) => {
      if (pointer && pointer !== 'mouse' && current !== g) {
        e.preventDefault();
        show(g);
      }
    });
  });
  document.addEventListener('click', () => {
    pointer = '';
  });
  document.addEventListener('pointerdown', (e) => {
    pointer = e.pointerType;
    if (current && !(e.target instanceof Element && e.target.closest('#plot .pt'))) hide();
  });
}

export {};
