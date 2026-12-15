import { movedSlugs } from './games/data.ts';

// WHY: These are the routes that render PlayPage or Redirect, both of which mark the page noindex;
// tests/e2e/sitemap.spec.ts holds the built sitemap to the pages' own robots tags.
export function inSitemap(page: string): boolean {
  const path = new URL(page).pathname;
  if (path === '/systems/' || /^\/(?:oneshots|games)\/[^/]+\/play\/$/.test(path)) return false;
  const run = /^\/oneshots\/([^/]+)\/$/.exec(path)?.[1];
  return !(run && movedSlugs().has(run));
}
