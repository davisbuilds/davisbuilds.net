// @ts-check
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import { unified } from '@astrojs/markdown-remark';
import rehypeSidenotes from './src/lib/rehype-sidenotes.mjs';
import remarkNoHtmlComments from './src/lib/remark-no-html-comments.mjs';
import { inSitemap } from './src/lib/sitemap.ts';
import { FILM_HREF } from './src/data/harnessviz.ts';

const SITE = 'https://davisbuilds.net';

export default defineConfig({
  site: SITE,
  trailingSlash: 'ignore',
  build: { format: 'directory' },
  integrations: [sitemap({ filter: inSitemap, customPages: [new URL(FILM_HREF, SITE).href] })],
  // WHY: Sandboxed demo frames have an opaque origin, so their font requests are
  // cross-origin. Dev and preview send this header; nginx sends it for
  // /oneshots/_vendor/ in production.
  server: { headers: { 'Access-Control-Allow-Origin': '*' } },
  // WHY: The margin-note plugin uses rehype, so the site selects the unified Markdown pipeline.
  markdown: { processor: unified({ remarkPlugins: [remarkNoHtmlComments], rehypePlugins: [rehypeSidenotes] }) },
});
