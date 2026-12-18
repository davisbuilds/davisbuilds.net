import { mkdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import sharp from 'sharp';
import { PAGES } from '../src/lib/site.ts';
import { launchPatchedChromium } from './browser-runtime.cjs';

const DIST = path.resolve('dist');
const OUT = path.join(DIST, 'menu');
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff2': 'font/woff2', '.json': 'application/json', '.mp4': 'video/mp4' };
const SIZES = {
  desktop: { viewport: { width: 1280, height: 1000 }, gutter: 24, height: 816, out: 1200 },
  phone: { viewport: { width: 390, height: 760 }, gutter: 12, height: 560, out: 780 },
};

const server = createServer((req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost');
  const file = path.join(DIST, pathname.endsWith('/') ? `${pathname}index.html` : pathname);
  try {
    if (!file.startsWith(DIST)) throw new Error('outside dist');
    const body = readFileSync(file);
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream' }).end(body);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;

mkdirSync(OUT, { recursive: true });
const browser = await launchPatchedChromium();
try {
  for (const colorScheme of ['light', 'dark']) {
    for (const [size, { viewport, gutter, height, out }] of Object.entries(SIZES)) {
      const context = await browser.newContext({ viewport, colorScheme, deviceScaleFactor: 2, reducedMotion: 'reduce' });
      const page = await context.newPage();
      for (const { key, href } of PAGES) {
        const response = await page.goto(`${origin}${href}`, { waitUntil: 'networkidle' });
        if (!response.ok()) throw new Error(`menu preview: ${href} answered ${response.status()}`);
        // WHY: The build has no telemetry, so a still would show "unavailable" for readings the live page has.
        await page.addStyleTag({ content: '[data-readout] .unavailable, [data-read], [data-empty] { visibility: hidden; }' });
        const placeholders = await page.evaluate(() => [...document.querySelectorAll('[data-readout], [data-readout] *')]
          .filter((el) => el.checkVisibility({ visibilityProperty: true }))
          .flatMap((el) => [...el.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.data.trim()))
          .filter((text) => /unavailable|no (valid )?reading/i.test(text)));
        if (placeholders.length) throw new Error(`menu preview: ${href} still shows "${placeholders[0]}"; hide it in this script`);
        await page.evaluate(() => document.fonts.ready);
        const head = await page.locator('.masthead').boundingBox();
        const clip = { x: Math.max(0, head.x - gutter), y: head.y + head.height + gutter / 2, width: Math.min(viewport.width, head.width + 2 * gutter), height };
        const shot = await page.screenshot({ clip });
        await sharp(shot).resize({ width: out }).webp({ quality: 78 }).toFile(path.join(OUT, `${key}-${colorScheme}-${size}.webp`));
      }
      await context.close();
    }
  }
} finally {
  await browser.close();
  server.close();
}
console.log(`menu: ${PAGES.length * 4} page previews`);
