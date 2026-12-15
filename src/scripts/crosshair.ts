// WHY: Build the chart with DOM calls so telemetry values remain data.
import { firstWeekDays, weekStarts, type WeeklySeries } from '../lib/telemetry-schema';

const NS = 'http://www.w3.org/2000/svg';
// WHY: The chart is drawn at its box's width (one unit is about one CSS pixel), so
// labels keep their size and nothing scrolls on a phone. Redrawn on resize.
const W_MIN = 240, W_MAX = 760, L_MIN = 36, R = 8, T = 18, B = 24;
const MONTH_GAP = 26; // WHY: a three-letter month label at 10px, plus air

type Attrs = Record<string, string | number>;
function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Attrs, parent?: Element): SVGElementTagNameMap[K] {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  parent?.append(el);
  return el;
}

// WHY: Leave 20% above the measured peak, then round to readable integer ticks.
// Varying the tick count avoids the old four-tick jump from 400 to 800.
export function axisMax(peak: number): { max: number; step: number } {
  if (!Number.isFinite(peak) || peak < 1) return { max: 4, step: 1 };
  const target = peak * 1.2;
  const magnitude = 10 ** Math.floor(Math.log10(target / 5));
  const options = [1, 2, 2.5, 5, 10].map((m) => {
    const step = Math.max(1, m * magnitude);
    const ticks = Math.ceil(target / step);
    return { max: ticks * step, step, ticks };
  }).filter(({ ticks }) => ticks <= 6);
  const { max, step } = options.reduce((best, next) => next.max < best.max ? next : best);
  return { max, step };
}

const fmt = (n: number) => n.toLocaleString('en-US');

export function weeklyChart(host: HTMLElement, read: HTMLElement, series: WeeklySeries): void {
  if (series.counts.length === 0) return;
  let drawn = 0;
  const draw = () => {
    const cw = host.clientWidth;
    if (!cw && host.closest('[hidden]')) return;
    const W = Math.round(Math.min(W_MAX, Math.max(W_MIN, cw || W_MAX)));
    if (W === drawn) return;
    drawn = W;
    host.replaceChildren(chart(W, read, series, Boolean(host.closest('.oled-screen'))));
  };
  draw();
  new ResizeObserver(draw).observe(host);
}

function chart(W: number, read: HTMLElement, series: WeeklySeries, oled = false): SVGSVGElement {
  const { counts } = series;
  const H = oled ? 148 : Math.round(Math.min(230, Math.max(170, W * 0.42)));
  const ink = oled ? 'var(--oled-ok)' : 'var(--ink)';
  const sig = oled ? 'var(--oled-signal)' : 'var(--signal)';
  const rule = oled ? 'rgba(255,255,255,0.12)' : 'var(--rule)';
  const starts = weekStarts(series.start, counts.length);
  const last = counts.length - 1;
  const firstDays = last > 0 ? firstWeekDays(series.start) : 7;
  const firstEnd = new Date(Date.parse(`${series.start}T00:00:00Z`) + (firstDays - 1) * 86_400_000).toISOString().slice(0, 10);
  const span = (i: number) => (i === 0 && firstDays < 7 ? `${starts[0]} to ${firstEnd}` : `week of ${starts[i]}`);
  const partial = (i: number) => (i === last ? 'in progress' : i === 0 && firstDays < 7 ? `partial week, ${firstDays} days` : '');
  const peak = counts.reduce((best, v, i) => (v > counts[best] ? i : best), 0);
  const { max, step } = axisMax(counts[peak]);
  // WHY: The 10px mono labels need about six pixels per character, including commas.
  const L = Math.max(L_MIN, fmt(max).length * 6 + 10);
  const pw = W - L - R, ph = H - T - B, bw = pw / counts.length;
  const y = (v: number) => T + ph - (v / max) * ph;

  const root = svg('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img' });
  const partialNote = firstDays < 7 ? `; the first week covers only ${span(0)}` : '';
  const peakAt = peak === 0 && firstDays < 7 ? `from ${span(0)}` : `in the ${span(peak)}`;
  root.setAttribute('aria-label', `Bar chart of GitHub contributions in Sunday-to-Saturday weeks: ${counts.length} weeks from ${starts[0]} through the week of ${starts[last]}, which is in progress${partialNote}. Peak: ${fmt(counts[peak])} ${peakAt}.`);
  const pattern = svg('pattern', { id: 'hatch', width: 4, height: 4, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' }, svg('defs', {}, root));
  svg('rect', { width: 2, height: 4, fill: sig }, pattern);

  for (let t = 0; t <= max; t += step) {
    svg('line', { x1: L, x2: W - R, y1: y(t), y2: y(t), stroke: rule, 'stroke-width': 1, ...(t ? { 'stroke-dasharray': '2 3' } : {}) }, root);
    svg('text', { x: L - 6, y: y(t) + 3.5, 'text-anchor': 'end', class: 'axis' }, root).textContent = fmt(t);
  }
  counts.forEach((v, i) => {
    const h = (v / max) * ph;
    const fill = partial(i) ? 'url(#hatch)' : i === peak ? sig : ink;
    const gap = bw < 6 ? 0.5 : 1;
    svg('rect', { class: 'bar', x: (L + i * bw + gap).toFixed(1), y: (T + ph - h).toFixed(1), width: (bw - 2 * gap).toFixed(1), height: h.toFixed(1), fill }, root);
  });
  let lastMonth = -1, lastX = -Infinity;
  starts.forEach((day, i) => {
    const d = new Date(`${day}T00:00:00Z`);
    if (d.getUTCMonth() === lastMonth) return;
    lastMonth = d.getUTCMonth();
    const x = L + i * bw;
    if (x - lastX < MONTH_GAP || x + MONTH_GAP - 6 > W) return;
    lastX = x;
    svg('text', { x: x.toFixed(1), y: H - 8, class: 'axis' }, root).textContent = d.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
  });

  const cross = svg('g', { opacity: 0, 'pointer-events': 'none' }, root);
  const cx = svg('line', { y1: T, y2: T + ph, stroke: sig, 'stroke-width': 1 }, cross);
  const cy = svg('line', { x1: L, x2: W - R, stroke: sig, 'stroke-width': 1, 'stroke-dasharray': '3 3' }, cross);
  const tagBg = svg('rect', { width: 34, height: 14, fill: sig }, cross);
  const tag = svg('text', { class: 'tag', 'text-anchor': 'middle' }, cross);

  const verb = matchMedia('(hover: hover)').matches ? 'hover' : 'tap';
  const idle = () => read.replaceChildren('Peak ', bold(fmt(counts[peak])), ` · ${span(peak)} · ${verb} to read any week`);
  const at = (clientX: number) => {
    const r = root.getBoundingClientRect();
    const i = Math.max(0, Math.min(counts.length - 1, Math.floor(((clientX - r.left) / r.width * W - L) / bw)));
    const v = counts[i], px = L + i * bw + bw / 2, py = y(v), ty = Math.max(1, py - 17);
    cx.setAttribute('x1', String(px)); cx.setAttribute('x2', String(px));
    cy.setAttribute('y1', String(py)); cy.setAttribute('y2', String(py));
    tag.textContent = fmt(v); tag.setAttribute('x', String(px)); tag.setAttribute('y', String(ty + 10.5));
    tagBg.setAttribute('x', String(px - 17)); tagBg.setAttribute('y', String(ty));
    cross.setAttribute('opacity', '1');
    const when = i === 0 && firstDays < 7 ? [bold(starts[0]), ' to ', bold(firstEnd)] : ['Week of ', bold(starts[i])];
    read.replaceChildren(...when, ' · ', bold(fmt(v)), ` contributions${partial(i) ? ` · ${partial(i)}` : ''}`);
  };
  root.addEventListener('pointermove', (e) => at(e.clientX));
  root.addEventListener('pointerdown', (e) => at(e.clientX));
  // WHY: A finger lifting also fires pointerleave; a tapped week stays until the next tap.
  root.addEventListener('pointerleave', (e) => {
    if (e.pointerType !== 'mouse') return;
    cross.setAttribute('opacity', '0');
    idle();
  });

  idle();
  return root;
}

function bold(text: string): HTMLElement {
  const b = document.createElement('b');
  b.textContent = text;
  return b;
}
