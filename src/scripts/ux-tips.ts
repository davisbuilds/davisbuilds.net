const $ = <T extends Element = HTMLElement>(s: string, root: ParentNode = document) => root.querySelector<T>(s)!;
const $$ = <T extends Element = HTMLElement>(s: string, root: ParentNode = document) => [...root.querySelectorAll<T>(s)];
const ux = $('.ux');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const k = () => (reduced.matches ? 0 : ux.classList.contains('ux-slow') ? 4 : 1);
const mode = (id: string, key = 'mode') => $(`#${id}`).dataset[key];
const replay = (el: Element, c: string) => {
  el.classList.remove(c);
  void (el as HTMLElement).offsetWidth;
  el.classList.add(c);
};
const ease = 'cubic-bezier(.2,.8,.2,1)';

const slow = $('#ux-slow');
slow.addEventListener('click', () => {
  const on = slow.getAttribute('aria-pressed') !== 'true';
  slow.setAttribute('aria-pressed', String(on));
  ux.classList.toggle('ux-slow', on);
});

const onMode: Record<string, (value: string) => void> = {};
for (const group of $$('.ux-tip .filters')) {
  group.addEventListener('click', (e) => {
    const b = (e.target as Element).closest('button');
    if (!b) return;
    for (const x of $$('button', group)) x.setAttribute('aria-pressed', String(x === b));
    const tip = group.closest<HTMLElement>('.ux-tip')!;
    tip.dataset[group.dataset.key ?? 'mode'] = b.value;
    onMode[tip.id]?.(b.value);
  });
}

let pulses = 0;
$('#pulse-btn').addEventListener('click', () => {
  pulses++;
  $('#pulse-count').textContent = String(pulses);
  replay($('#pulse-btn'), 'ux-go');
  replay($('#pulse-count'), 'ux-go');
});

const expandArea = $('#expand-area');
const modal = $('#expand-modal');
let slot: HTMLElement | null = null;
let opened: HTMLElement | null = null;
const place = (el: HTMLElement, r: DOMRect, s: DOMRect) =>
  Object.assign(el.style, { position: 'absolute', left: `${r.left - s.left}px`, top: `${r.top - s.top}px`, width: `${r.width}px`, height: `${r.height}px` });
function openCard(card: HTMLElement) {
  if (opened) return;
  if (mode('expand') === 'modal') {
    modal.replaceChildren(...[...card.children].map((c) => c.cloneNode(true)));
    modal.classList.add('ux-show');
    opened = modal;
    return;
  }
  const s = expandArea.getBoundingClientRect();
  const r = card.getBoundingClientRect();
  slot = document.createElement('div');
  slot.style.height = `${r.height}px`;
  card.before(slot);
  place(card, r, s);
  void card.offsetWidth;
  card.classList.add('ux-open');
  Object.assign(card.style, { left: '12px', top: '12px', width: `${s.width - 24}px`, height: `${s.height - 24}px` });
  card.classList.add('ux-full');
  opened = card;
}
function closeCard() {
  if (!opened) return;
  const card = opened;
  opened = null;
  if (card === modal) {
    modal.classList.remove('ux-show');
    return;
  }
  card.classList.remove('ux-full');
  const held = slot!;
  place(card, held.getBoundingClientRect(), expandArea.getBoundingClientRect());
  setTimeout(() => {
    card.classList.remove('ux-open');
    card.removeAttribute('style');
    held.remove();
  }, 450 * k() + 20);
  slot = null;
}
expandArea.addEventListener('click', (e) => {
  const target = e.target as Element;
  if (target.closest('.ux-x')) return closeCard();
  const card = target.closest<HTMLElement>('.ux-card');
  if (card && !card.classList.contains('ux-open')) openCard(card);
});
expandArea.addEventListener('keydown', (e) => {
  const card = (e.target as Element).closest<HTMLElement>('.ux-card');
  if (card && e.target === card && (e.key === 'Enter' || e.key === ' ')) {
    e.preventDefault();
    openCard(card);
  }
  if (e.key === 'Escape') closeCard();
});
onMode.expand = () => closeCard();

for (const icon of $$<HTMLButtonElement & { timer?: number }>('.ux-ic')) {
  icon.addEventListener('click', () => {
    icon.classList.toggle('ux-on');
    if (icon.dataset.auto && icon.classList.contains('ux-on')) {
      clearTimeout(icon.timer);
      icon.timer = window.setTimeout(() => icon.classList.remove('ux-on'), 1400 + 600 * k());
    }
  });
}

const frame = $('#rubber-frame');
const track = $('#rubber-track');
const rubberRead = $('#rubber-read');
let stiffness = 0.55;
let dragging = false;
let startX = 0;
let pointerX = 0;
let offset = 0;
const band = (x: number, d: number) => (1 - 1 / ((x * stiffness) / d + 1)) * d;
const setX = (v: number) => {
  offset = v;
  track.style.transform = `translateX(${v}px)`;
};
frame.addEventListener('pointerdown', (e) => {
  dragging = true;
  frame.setPointerCapture(e.pointerId);
  pointerX = e.clientX;
  startX = offset;
  track.style.transition = 'none';
});
frame.addEventListener('pointermove', (e) => {
  if (!dragging) return;
  const w = frame.clientWidth;
  const min = Math.min(0, w - track.offsetWidth);
  const raw = startX + (e.clientX - pointerX);
  const hard = mode('rubber') === 'hard';
  let v = raw;
  let past = 0;
  if (raw > 0) {
    past = raw;
    v = hard ? 0 : band(raw, w);
  } else if (raw < min) {
    past = min - raw;
    v = hard ? min : min - band(past, w);
  }
  setX(v);
  rubberRead.textContent = past > 0
    ? `Finger ${Math.round(past)}px past the edge, content ${Math.round(Math.abs(v - (raw > 0 ? 0 : min)))}px`
    : 'Inside the bounds: content tracks the finger 1:1';
});
const release = () => {
  if (!dragging) return;
  dragging = false;
  const min = Math.min(0, frame.clientWidth - track.offsetWidth);
  track.style.transition = `transform ${480 * k()}ms ${ease}`;
  setX(Math.max(min, Math.min(0, offset)));
};
frame.addEventListener('pointerup', release);
frame.addEventListener('pointercancel', release);
$<HTMLInputElement>('#rubber-c').addEventListener('input', (e) => {
  stiffness = Number((e.target as HTMLInputElement).value);
  $('#rubber-cv').textContent = stiffness.toFixed(2);
});

const masks = $('#masks-area');
const reveal = () => {
  masks.classList.add('ux-nt', 'ux-hide');
  void masks.offsetWidth;
  masks.classList.remove('ux-nt');
  requestAnimationFrame(() => requestAnimationFrame(() => masks.classList.remove('ux-hide')));
};
$('#masks-go').addEventListener('click', reveal);
onMode.masks = reveal;

const tiles = $('#stage-tiles');
tiles.addEventListener('click', (e) => {
  const tile = (e.target as Element).closest('.ux-t');
  if (!tile) return;
  const was = tile.classList.contains('ux-sel');
  for (const t of $$('.ux-t', tiles)) t.classList.remove('ux-sel');
  tiles.classList.toggle('ux-focus', !was);
  if (!was) tile.classList.add('ux-sel');
});

const fittsArea = $('#fitts-area');
const fittsStart = $('#fitts-start');
const fittsTarget = $('#fitts-tgt');
const chart = $<SVGSVGElement>('#fitts-chart');
const fittsHint = 'Press Start, then hit the target fast.';
let fittsT0 = 0;
let fittsD = 0;
let fittsW = 0;
let trials: [number, number][] = [];
fittsStart.addEventListener('click', () => {
  const a = fittsArea.getBoundingClientRect();
  const w = Math.round(14 + Math.random() * 58);
  const x = Math.max(130, Math.random() * (a.width - w - 12));
  const y = 8 + Math.random() * (a.height - w - 16);
  Object.assign(fittsTarget.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${w}px` });
  fittsTarget.hidden = false;
  fittsStart.style.visibility = 'hidden';
  fittsD = Math.hypot(x + w / 2 - 56, y + w / 2 - a.height / 2);
  fittsW = w;
  fittsT0 = performance.now();
});
fittsTarget.addEventListener('click', () => {
  const t = performance.now() - fittsT0;
  const id = Math.log2(fittsD / fittsW + 1);
  trials.push([id, t]);
  fittsTarget.hidden = true;
  fittsStart.style.visibility = 'visible';
  $('#fitts-read').textContent = `${Math.round(t)}ms for a ${fittsW}px target ${Math.round(fittsD)}px away (${id.toFixed(1)} bits), ${trials.length} ${trials.length === 1 ? 'trial' : 'trials'}`;
  drawChart();
});
$('#fitts-clr').addEventListener('click', () => {
  trials = [];
  drawChart();
  $('#fitts-read').textContent = fittsHint;
});
function drawChart() {
  const w = chart.clientWidth;
  const h = 170;
  const [l, b, t, r] = [44, 30, 12, 12];
  chart.setAttribute('viewBox', `0 0 ${w} ${h}`);
  const ym = Math.max(1200, ...trials.map((p) => p[1])) * 1.05;
  const xm = 5;
  const X = (v: number) => l + (v / xm) * (w - l - r);
  const Y = (v: number) => h - b - (v / ym) * (h - b - t);
  let s = `<line x1="${l}" y1="${h - b}" x2="${w - r}" y2="${h - b}" class="ux-axis"/><line x1="${l}" y1="${t}" x2="${l}" y2="${h - b}" class="ux-axis"/>`;
  s += `<text x="${w - r}" y="${h - 8}" text-anchor="end">Index of difficulty, bits →</text><text x="${l - 6}" y="${t + 10}" text-anchor="end">${Math.round(ym / 100) / 10}s</text><text x="${l - 6}" y="${h - b}" text-anchor="end">0</text>`;
  if (trials.length >= 3) {
    const n = trials.length;
    const mx = trials.reduce((a, p) => a + p[0], 0) / n;
    const my = trials.reduce((a, p) => a + p[1], 0) / n;
    const sxy = trials.reduce((a, p) => a + (p[0] - mx) * (p[1] - my), 0);
    const sxx = trials.reduce((a, p) => a + (p[0] - mx) ** 2, 0) || 1;
    const slope = sxy / sxx;
    const icpt = my - slope * mx;
    s += `<line x1="${X(0)}" y1="${Y(Math.max(0, icpt))}" x2="${X(xm)}" y2="${Y(Math.min(ym, Math.max(0, icpt + slope * xm)))}" class="ux-fit"/><text x="${w - r}" y="${t + 10}" text-anchor="end">fit: ${Math.round(icpt)} + ${Math.round(slope)}·ID ms</text>`;
  } else s += `<text x="${(l + w) / 2}" y="${(h - b) / 2 + 4}" text-anchor="middle">Your trials will plot here</text>`;
  s += trials.map((p) => `<circle cx="${X(Math.min(p[0], xm))}" cy="${Y(Math.min(p[1], ym))}" r="5" class="ux-pt"/>`).join('');
  chart.innerHTML = s;
}
new ResizeObserver(drawChart).observe(chart);

const CITIES = ['Lisbon', 'Oslo', 'Tokyo', 'Lima', 'Cairo', 'Quito', 'Seoul', 'Dakar', 'Hanoi', 'Accra', 'Riga', 'Doha', 'Bern', 'Rome', 'Kyiv', 'Perth'];
const COUNTS = [2, 4, 8, 16];
const question = $('#hicks-q');
const results: Record<number, number[]> = { 2: [], 4: [], 8: [], 16: [] };
let hicksT0 = 0;
let wanted = '';
let roundSize = 0;
let pendingRound = 0;
const shuffle = <T>(xs: T[]) => {
  const a = xs.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
const ask = (head: string, body: string) => {
  question.innerHTML = `<p class="ux-find">${head}</p>${body}`;
};
const startButton = (label: string) => `<button class="keycap" type="button" id="hicks-go">${label}</button>`;
function drawRows() {
  const avg = (n: number) => (results[n].length ? results[n].reduce((a, b) => a + b, 0) / results[n].length : 0);
  const top = Math.max(...COUNTS.map(avg), 1);
  $('#hicks-rows').innerHTML = COUNTS.map((n) => {
    const a = avg(n);
    return `<div class="ux-row"><span>${n} options</span><div class="ux-tr"><i style="width:${(a / top) * 100}%"></i></div><span>${a ? `${Math.round(a)}ms · ${results[n].length}×` : 'not tried'}</span></div>`;
  }).join('');
}
function startRound() {
  const n = Number(mode('hicks', 'n'));
  const options = shuffle(CITIES).slice(0, n);
  wanted = options[Math.floor(Math.random() * n)];
  roundSize = n;
  hicksT0 = 0;
  clearTimeout(pendingRound);
  ask(`Find ${wanted}`, '<p class="ux-read">Options appear in a moment…</p>');
  pendingRound = window.setTimeout(() => {
    ask(`Find ${wanted}`, `<div class="ux-opts">${options.map((c) => `<button type="button">${c}</button>`).join('')}</div>`);
    hicksT0 = performance.now();
  }, 900);
}
question.addEventListener('click', (e) => {
  const b = (e.target as Element).closest('button');
  if (!b) return;
  if (b.id === 'hicks-go') return startRound();
  if (!hicksT0) return;
  if (b.textContent !== wanted) {
    b.classList.add('ux-bad');
    return;
  }
  const t = performance.now() - hicksT0;
  const n = roundSize;
  hicksT0 = 0;
  results[n].push(t);
  drawRows();
  ask(`${Math.round(t)}ms with ${n} options`, startButton('Next round'));
});
onMode.hicks = () => {
  clearTimeout(pendingRound);
  hicksT0 = 0;
  ask('Find the city', startButton('Start a round'));
};
drawRows();

const latency = $<HTMLInputElement>('#doherty-lat');
function feel() {
  const v = Number(latency.value);
  $('#doherty-lv').textContent = `${v}ms`;
  $('#doherty-feel').textContent = v <= 100 ? 'Feels instant.' : v <= 400 ? 'Under the threshold: fluid.' : v <= 1000 ? 'A noticeable wait.' : 'Flow broken without help.';
}
latency.addEventListener('input', feel);
feel();
for (const like of $$<HTMLButtonElement & { timer?: number }>('.ux-like')) {
  like.addEventListener('click', () => {
    if (like.classList.contains('ux-busy')) return;
    const note = $('small', like.parentElement!);
    const base = note.dataset.base!;
    const on = like.getAttribute('aria-pressed') !== 'true';
    const wait = Number(latency.value);
    const done = () => like.setAttribute('aria-pressed', String(on));
    if (mode('doherty') === 'opt') {
      done();
      note.textContent = 'Saving…';
      clearTimeout(like.timer);
      like.timer = window.setTimeout(() => { note.textContent = on ? 'Saved' : base; }, wait);
    } else {
      like.classList.add('ux-busy');
      note.textContent = base;
      setTimeout(() => {
        like.classList.remove('ux-busy');
        done();
      }, wait);
    }
  });
}

const lanes = $('#easeout-area');
$('#easeout-go').addEventListener('click', () => {
  const d = 500 * k();
  const dots = $$('.ux-dot', lanes);
  for (const x of dots) {
    x.style.transition = 'none';
    x.style.left = '0';
  }
  void lanes.offsetWidth;
  for (const x of dots) {
    x.style.transition = `left ${d}ms ${x.dataset.e}`;
    x.style.left = 'calc(100% - 28px)';
  }
});

const drawer = $('#interrupt-dr');
let drawerOpen = false;
const toggleDrawer = () => {
  drawerOpen = !drawerOpen;
  if (mode('interrupt') === 'trans') drawer.classList.toggle('ux-in', drawerOpen);
  else {
    drawer.classList.remove('ux-kin', 'ux-kout');
    void drawer.offsetWidth;
    drawer.classList.add(drawerOpen ? 'ux-kin' : 'ux-kout');
  }
};
$('#interrupt-tg').addEventListener('click', toggleDrawer);
$('#interrupt-dbl').addEventListener('click', () => {
  toggleDrawer();
  setTimeout(toggleDrawer, 250 * k());
});
onMode.interrupt = () => {
  drawerOpen = false;
  drawer.className = 'ux-drawer';
};

const originArea = $('#origin-area');
originArea.addEventListener('click', (e) => {
  const trigger = (e.target as Element).closest<HTMLElement>('.ux-ob');
  const pop = trigger ? $(`#${trigger.dataset.p}`) : null;
  const was = pop?.classList.contains('ux-show');
  for (const p of $$('.ux-pop', originArea)) p.classList.remove('ux-show');
  if (pop && !was) pop.classList.add('ux-show');
});

const sheet = $('#swipe-sheet');
const scrim = $('#swipe-scrim');
const reopen = $('#swipe-open');
const swipeRead = $('#swipe-read');
let sheetDrag = false;
let sheetY0 = 0;
let sheetDy = 0;
let samples: [number, number][] = [];
const setY = (y: number) => {
  sheet.style.transform = `translateY(${y}px)`;
  scrim.style.opacity = String(0.35 * Math.max(0, 1 - Math.max(0, y) / sheet.offsetHeight));
};
sheet.addEventListener('pointerdown', (e) => {
  sheetDrag = true;
  sheet.setPointerCapture(e.pointerId);
  sheetY0 = e.clientY;
  sheetDy = 0;
  samples = [[performance.now(), 0]];
  sheet.style.transition = scrim.style.transition = 'none';
});
sheet.addEventListener('pointermove', (e) => {
  if (!sheetDrag) return;
  const now = performance.now();
  sheetDy = e.clientY - sheetY0;
  samples.push([now, sheetDy]);
  samples = samples.filter((s) => now - s[0] < 150);
  setY(sheetDy > 0 ? sheetDy : -band(-sheetDy, sheet.offsetHeight));
});
const letGo = () => {
  if (!sheetDrag) return;
  sheetDrag = false;
  const now = performance.now();
  const h = sheet.offsetHeight;
  const recent = samples.filter((s) => now - s[0] < 100);
  const v = recent.length > 1 ? (recent[recent.length - 1][1] - recent[0][1]) / Math.max(16, now - recent[0][0]) : 0;
  const bySpeedRule = mode('swipe') === 'speed';
  const byDistance = sheetDy > (bySpeedRule ? 0.25 : 0.5) * h;
  const bySpeed = bySpeedRule && v > 0.5 && sheetDy > 8;
  const dismiss = byDistance || bySpeed;
  if (Math.abs(sheetDy) < 3 && !dismiss) return setY(0);
  swipeRead.textContent = `Released after ${Math.round(Math.max(0, sheetDy))}px at ${Math.max(0, v).toFixed(2)}px/ms: ${dismiss ? (byDistance ? 'dismissed by distance' : 'dismissed by speed') : 'snapped back'}`;
  sheet.style.transition = `transform ${(dismiss ? 260 : 420) * k()}ms ${ease}`;
  scrim.style.transition = `opacity ${260 * k()}ms`;
  if (dismiss) {
    setY(h + 30);
    setTimeout(() => { reopen.hidden = false; }, 260 * k());
  } else setY(0);
};
sheet.addEventListener('pointerup', letGo);
sheet.addEventListener('pointercancel', letGo);
reopen.addEventListener('click', () => {
  reopen.hidden = true;
  sheet.style.transition = 'none';
  setY(sheet.offsetHeight + 30);
  void sheet.offsetWidth;
  sheet.style.transition = `transform ${420 * k()}ms ${ease}`;
  scrim.style.transition = `opacity ${420 * k()}ms`;
  setY(0);
});

let coffees = 0;
function drawCards() {
  for (const card of $$('.ux-loy')) {
    const n = Number(card.dataset.n);
    const bonus = Number(card.dataset.bonus);
    const have = bonus + coffees;
    const pct = Math.min(100, Math.round((have / n) * 100));
    const left = Math.max(0, n - have);
    $('.ux-stamps', card).innerHTML = Array.from({ length: n }, (_, i) => `<i class="${i < bonus ? 'ux-bn' : i < have ? 'ux-f' : ''}"></i>`).join('');
    $('.ux-gbar i', card).style.width = `${pct}%`;
    $('.ux-gp', card).textContent = left ? `${pct}% done · ${left} to go` : 'Free coffee earned';
  }
}
$('#goal-buy').addEventListener('click', () => {
  if (coffees < 10) {
    coffees++;
    drawCards();
  }
});
$('#goal-rst').addEventListener('click', () => {
  coffees = 0;
  drawCards();
});
drawCards();

const phone = $<HTMLInputElement>('#postel-in');
const verdict = (el: HTMLElement, ok: boolean, head: string, note: string) => {
  el.classList.toggle('ux-no', !ok);
  $('b', el).textContent = head;
  $('small', el).textContent = note;
};
const pretty = (d: string) => `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
function checkPhone() {
  const v = phone.value;
  const strict = /^\d{10}$/.test(v);
  verdict($('#postel-strict'), strict, strict ? 'Accepted' : 'Rejected', strict ? 'Stored as typed.' : 'Enter 10 digits, no spaces or symbols.');
  let d = v.replace(/\D/g, '');
  if (d.length === 11 && d[0] === '1') d = d.slice(1);
  const forgiving = $('#postel-forgiving');
  if (/[a-z]/i.test(v)) verdict(forgiving, false, 'Rejected', 'Letters can’t be read as a phone number.');
  else if (d.length === 10) verdict(forgiving, true, 'Accepted', `Shown as ${pretty(d)}, stored as +1${d}.`);
  else verdict(forgiving, false, 'Rejected', `A US number needs 10 digits; this has ${d.length}.`);
}
for (const chip of $$<HTMLButtonElement>('.ux-chips button')) {
  chip.addEventListener('click', () => {
    phone.value = chip.dataset.v!;
    checkPhone();
  });
}
phone.addEventListener('input', checkPhone);
checkPhone();
