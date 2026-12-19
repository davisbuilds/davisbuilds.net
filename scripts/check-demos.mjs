import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { launchPatchedChromium } from './browser-runtime.cjs';
import { drawnPixels, MIN_DRAWN_PIXELS } from '../src/lib/oneshots/pixels.ts';
import { FILM_HREF } from '../src/data/harnessviz.ts';

const args = process.argv.slice(2);
const opt = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const shots = opt('--shots', null);
const seconds = Number(opt('--seconds', '6'));
const external = opt('--origin', null);
const port = 4393;
const origin = external ?? `http://localhost:${port}`;

const { runs } = JSON.parse(readFileSync('src/generated/oneshots/runs.json', 'utf8'));
const { games } = JSON.parse(readFileSync('src/generated/games/games.json', 'utf8'));
const moved = new Set(games.map((g) => g.run.slug));
const demos = [
  ...runs.filter((r) => r.demo && !moved.has(r.slug)).map((run) => ({ run, base: `/oneshots/${run.slug}/` })),
  ...games.filter((g) => g.run.demo).map(({ run }) => ({ run, base: `/games/${run.slug}/` })),
];

const server = external ? null : spawn('pnpm', ['exec', 'astro', 'preview', '--port', String(port), '--ignore-lock'], { stdio: 'ignore' });
for (let i = 0; ; i++) {
  try {
    if ((await fetch(origin)).ok) break;
  } catch {}
  if (i > 60) throw new Error('preview server did not start');
  await new Promise((r) => setTimeout(r, 500));
}

// WHY: Software WebGL, so WebGL2 demos render in headless Chromium without a GPU.
const browser = await launchPatchedChromium({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
if (shots) mkdirSync(shots, { recursive: true });
let failed = false;
try {
  for (const { run, base } of demos) {
    // WHY: A modest viewport: demos size their canvases to the window, and software
    // WebGL on a 2-core CI runner slows with every pixel.
    const context = await browser.newContext({ viewport: { width: 960, height: 600 } });
    await context.addInitScript(() => {
      const getContext = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type, attrs) {
        const webgl = /^(webgl2?|experimental-webgl)$/.test(type);
        return getContext.call(this, type, webgl ? { ...attrs, preserveDrawingBuffer: true } : attrs);
      };
    });
    const page = await context.newPage();
    const offsite = new Set();
    const separate = new Set();
    const errors = [];
    const csp = [];
    page.on('request', (req) => {
      const u = new URL(req.url());
      if (!['http:', 'https:'].includes(u.protocol)) return;
      if (u.origin !== origin) offsite.add(u.host);
      else if (req.frame() !== page.mainFrame() && u.pathname !== run.demo.src) separate.add(u.pathname);
    });
    page.on('console', (msg) => {
      const text = msg.text();
      if (/Content.Security.Policy/i.test(text)) csp.push(text.slice(0, 160));
      else if (msg.type() === 'error') errors.push(text.slice(0, 160));
    });
    page.on('pageerror', (err) => errors.push(String(err).slice(0, 160)));
    let frame;
    let drawn = 0;
    let via = 'canvas';
    try {
      await page.goto(`${origin}${base}play/`);
      await page.waitForTimeout(seconds * 1000);
      frame = page.frames().find((f) => f.url().includes(`${base}files/`));
      if (frame) {
        // WHY: Measure visible pixels so an off-screen, clipped, or covered canvas cannot pass the drawing gate.
        const GRID = 8;
        const canvases = await frame.evaluate((grid) =>
          [...document.querySelectorAll('canvas')].flatMap((c) => {
            if (c.width * c.height === 0) return [];
            if (!c.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true })) return [];
            for (let el = c; el; el = el.parentElement) {
              const cs = getComputedStyle(el);
              if (cs.filter !== 'none' || cs.clipPath !== 'none' || cs.maskImage !== 'none' || cs.mixBlendMode !== 'normal') return [];
            }
            const r = c.getBoundingClientRect();
            const cells = [];
            const [cw, ch] = [r.width / grid, r.height / grid];
            const onTop = (x, y) => document.elementFromPoint(x, y) === c;
            for (let i = 0; i < grid; i++) for (let j = 0; j < grid; j++) {
              const [x0, y0, x1, y1] = [r.left + i * cw + 1, r.top + j * ch + 1, r.left + (i + 1) * cw - 1, r.top + (j + 1) * ch - 1];
              if (onTop((x0 + x1) / 2, (y0 + y1) / 2) && onTop(x0, y0) && onTop(x1, y0) && onTop(x0, y1) && onTop(x1, y1)) cells.push([i, j]);
            }
            return cells.length ? [{ url: c.toDataURL('image/png'), cells }] : [];
          }), GRID);
        for (const { url, cells } of canvases) drawn += await drawnPixels(Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'), { size: GRID, cells });
      }
      // WHY: A page screenshot clipped to the frame. An element screenshot waits for
      // the frame to hold still across animation frames, which a busy demo may
      // never do.
      const clip = await page.locator('iframe').first().boundingBox();
      if (frame && clip && drawn < MIN_DRAWN_PIXELS) {
        via = 'screenshot';
        // WHY: A demo behind an overlay can keep software WebGL busy enough that a
        // capture times out. Try three times, stopping the demo's animation
        // loop after a timeout so the compositor can catch up.
        for (let attempt = 1; ; attempt++) {
          try {
            drawn = await drawnPixels(await page.screenshot({ clip, timeout: 30_000 }));
            break;
          } catch (err) {
            if (attempt === 3) throw err;
            await frame.evaluate(() => {
              window.requestAnimationFrame = () => 0;
            });
            await page.waitForTimeout(1000);
          }
        }
      }
      if (shots) await page.screenshot({ path: path.join(shots, `${run.slug}.png`), timeout: 60_000 });
    } catch (err) {
      errors.push(`check failed: ${String(err).split('\n')[0].slice(0, 160)}`);
    }
    const drew = drawn >= MIN_DRAWN_PIXELS;
    const ok = Boolean(frame) && offsite.size === 0 && separate.size === 0 && csp.length === 0 && errors.length === 0 && drew;
    failed ||= !ok;
    console.log(`${ok ? 'OK  ' : 'FAIL'} ${base.padEnd(32)} frame=${Boolean(frame)} offsite=${[...offsite].join(',') || 0} separate=${separate.size} csp=${csp.length} errors=${errors.length} drawn=${drawn}px via ${via}`);
    for (const e of [...[...separate].map((p) => `separate request: ${p}`), ...csp, ...errors].slice(0, 4)) console.log(`       ${e}`);
    await context.close();
  }
  failed = !(await checkFilm()) || failed;
} finally {
  await browser.close();
  server?.kill();
}
process.exit(failed ? 1 : 0);

async function checkFilm() {
  const address = new URL(FILM_HREF, 'https://davisbuilds.net').href;
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const offsite = new Set();
  const outside = new Set();
  const bad = [];
  const errors = [];
  context.on('request', (req) => {
    const u = new URL(req.url());
    if (!['http:', 'https:'].includes(u.protocol)) return;
    if (u.origin !== origin) offsite.add(u.host);
    else if (!u.pathname.startsWith(FILM_HREF)) outside.add(u.pathname);
  });
  context.on('requestfailed', (req) => bad.push(`${new URL(req.url()).pathname}: ${req.failure()?.errorText}`));
  context.on('response', (res) => { if (res.status() >= 400) bad.push(`${new URL(res.url()).pathname}: ${res.status()}`); });
  const watch = (page) => {
    page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text().slice(0, 160)); });
    page.on('pageerror', (err) => errors.push(String(err).slice(0, 160)));
  };
  const drawn = async (page) => drawnPixels(await page.locator('#film').screenshot({ timeout: 30_000 }));
  const facts = {};
  try {
    const page = await context.newPage();
    watch(page);
    await page.goto(`${origin}${FILM_HREF}`);
    await page.waitForFunction(() => window.Film && window.FilmModel, null, { timeout: 15_000 }).catch(() => { throw new Error('the film did not start; is this a fixture build?'); });
    const head = await page.evaluate(() => {
      const meta = (p) => document.querySelector(`meta[property="${p}"], meta[name="${p}"]`)?.content;
      return { canonical: document.querySelector('link[rel="canonical"]')?.href, url: meta('og:url'), image: meta('og:image'), card: meta('twitter:image'), home: document.getElementById('home')?.href };
    });
    if (head.canonical !== address || head.url !== address) errors.push(`the page names ${head.canonical} / ${head.url} as its address, not ${address}`);
    for (const image of new Set([head.image, head.card])) {
      if (!image?.startsWith(address)) { errors.push(`its share picture ${image} is not under ${address}`); continue; }
      const res = await fetch(`${origin}${FILM_HREF}${image.slice(address.length)}`);
      if (!res.ok || !Buffer.from(await res.arrayBuffer()).subarray(1, 4).equals(Buffer.from('PNG'))) errors.push(`its share picture ${image} is not served as a PNG`);
    }
    if (head.home !== 'https://davisbuilds.net/') errors.push(`its link home goes to ${head.home}`);
    facts.still = await drawn(page);
    await page.locator('#bigplay').click();
    await page.waitForTimeout(3000);
    const played = await page.evaluate(() => ({ t: window.Film.state.t, playing: window.Film.state.playing, hash: location.hash }));
    facts.played = played.t;
    if (!played.playing || played.t < 1.5) errors.push(`it did not play: ${played.t.toFixed(2)} s in after 3 s`);
    if (!/^#b=\d+&h=[a-z0-9-]+$/.test(played.hash)) errors.push(`playing did not keep the beat in the address (${played.hash})`);
    facts.playing = await drawn(page);
    const { beat, harness, chapter } = await page.evaluate(() => {
      const { beats, chapters } = window.Film;
      const c = chapters[Math.floor(chapters.length / 2)];
      return { beat: c.first + 1 < beats.length && beats[c.first + 1].ch === beats[c.first].ch ? c.first + 1 : c.first, harness: window.FilmModel.ORDER.at(-1), chapter: c.title };
    });
    await page.close();
    const deep = await context.newPage();
    watch(deep);
    await deep.goto(`${origin}${FILM_HREF}#b=${beat}&h=${harness}`);
    await deep.waitForFunction(() => window.Film, null, { timeout: 15_000 });
    await deep.waitForTimeout(500);
    const opened = await deep.evaluate(() => {
      const { beats, state } = window.Film;
      return { beat: beats.findLastIndex((b) => state.t >= b.start), h: state.h, pressed: document.querySelector(`#who [data-h="${state.h}"]`)?.getAttribute('aria-pressed'), kick: document.getElementById('kick').textContent };
    });
    facts.deep = `b=${opened.beat}&h=${opened.h}`;
    if (opened.beat !== beat || opened.h !== harness || opened.pressed !== 'true') errors.push(`#b=${beat}&h=${harness} opened at beat ${opened.beat} with ${opened.h} (pressed: ${opened.pressed})`);
    if (!opened.kick.includes(chapter)) errors.push(`#b=${beat} opened in "${opened.kick}", not chapter "${chapter}"`);
    facts.deepDrawn = await drawn(deep);
    if (shots) await deep.screenshot({ path: path.join(shots, 'harnessviz.png') });
  } catch (err) {
    errors.push(`check failed: ${String(err).split('\n')[0].slice(0, 160)}`);
  }
  await context.close();
  const drew = [facts.still, facts.playing, facts.deepDrawn].every((n) => n >= MIN_DRAWN_PIXELS);
  const ok = drew && offsite.size === 0 && outside.size === 0 && bad.length === 0 && errors.length === 0;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${FILM_HREF.padEnd(32)} offsite=${[...offsite].join(',') || 0} outside=${outside.size} failed=${bad.length} errors=${errors.length} drawn=${facts.still ?? 0}/${facts.playing ?? 0}/${facts.deepDrawn ?? 0}px played=${(facts.played ?? 0).toFixed(1)}s deep=${facts.deep ?? '-'}`);
  for (const e of [...[...outside].map((p) => `outside its folder: ${p}`), ...bad, ...errors].slice(0, 6)) console.log(`       ${e}`);
  return ok;
}
