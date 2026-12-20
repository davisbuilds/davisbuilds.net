import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

const dist = join(process.cwd(), 'dist');
const NOINDEX = /<meta name="robots" content="[^"]*noindex/;

const pages = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? pages(join(dir, f)) : f === 'index.html' ? [join(dir, f)] : []));
const pathOf = (file: string) => file.slice(dist.length).replace(/index\.html$/, '');
const sitemapPaths = () => [...readFileSync(join(dist, 'sitemap-0.xml'), 'utf8').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]).pathname);

test.describe('sitemap (asserted on dist/)', () => {
  test('control: the build has noindex pages of each kind, so their absence below means something', () => {
    const noindex = pages(dist).filter((f) => NOINDEX.test(readFileSync(f, 'utf8'))).map(pathOf);
    expect(noindex).toEqual(expect.arrayContaining(['/systems/', '/oneshots/fixture-game/', '/oneshots/fixture-game/play/', '/oneshots/fixture-demo/play/', '/games/fixture-game/play/']));
  });

  test('lists no page that marks itself noindex', () => {
    const listed = sitemapPaths();
    const marked = listed.filter((p) => NOINDEX.test(readFileSync(join(dist, p, 'index.html'), 'utf8')));
    expect(marked).toEqual([]);
  });

  test('still lists every indexable site page (demo files are not site pages)', () => {
    const indexable = pages(dist).filter((f) => !NOINDEX.test(readFileSync(f, 'utf8'))).map(pathOf).filter((p) => !p.includes('/files/'));
    expect(indexable).toEqual(expect.arrayContaining(['/', '/games/fixture-game/', '/oneshots/fixture-demo/', '/writing/published-essay/', '/harnessviz/']));
    expect(sitemapPaths()).toEqual(expect.arrayContaining(indexable));
  });
});
