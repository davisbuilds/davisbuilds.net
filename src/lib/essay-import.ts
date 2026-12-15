import { createMarkdownProcessor } from '@astrojs/markdown-remark';
import { parse } from 'yaml';
import { essaySchema } from './essay-schema.ts';
import { commentLines, nodeCommentLines } from './html-comments.ts';

export type Imported = { slug: string; markdown: string };

const SITE_KEYS = ['title', 'description', 'created', 'updated', 'published', 'status', 'confidence', 'importance', 'tags', 'written_by', 'also_on', 'canonical'] as const;
const REQUIRED = ['title', 'description', 'created', 'updated', 'published', 'status', 'confidence', 'importance'] as const;
const VAULT_ONLY_TAGS = new Set(['writing']);
const DATES = new Set(['created', 'updated', 'published']);

// WHY: Check text nodes so unsupported note syntax inside a code example remains literal.
const OBSIDIAN_ONLY: [RegExp, string][] = [
  [/(?<!\\)!?\[\[[^\]]*\]\]/, 'wikilink or embed'],
  [/(?<!\\)==[^=\s](?:[^=]*[^=\s])?==/, 'highlight'],
  [/(?<!\\)%%/, 'comment'],
  [/(?<!\\)\^\[/, 'inline footnote'],
];
const CALLOUT = /^\[![^\]]+\]/;
const PHRASING_BLOCKS = new Set(['paragraph', 'heading', 'tableCell']);
const BLOCK_ID = /(?:^|[ \t])\^[A-Za-z0-9-]+[ \t]*$/;
const isNoteLink = (url: string) => !/^[a-z][a-z0-9+.-]*:/i.test(url) && !/^[/#?]/.test(url) && /\.md$/i.test(url.replace(/[?#].*$/, ''));

// WHY: The ignored frontmatter note identity prevents an import from overwriting another source’s essay.
// It is the note's file name alone, so nothing about the vault's folders reaches the public repository.
const SOURCE_PREFIX = 'imported from vault note ';

export function sourceOf(markdown: string): { note: string } | null {
  const m = /^---\n# imported from vault note ("(?:[^"\\]|\\.)*")/.exec(markdown);
  return m ? { note: (JSON.parse(m[1]) as string).split('/').at(-1)! } : null;
}

export function slugFromFileName(fileName: string): string {
  return fileName
    .replace(/\.md$/i, '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/['’]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

const blank = (v: unknown) => v === null || v === undefined || (typeof v === 'string' && !v.trim());

type MdNode = {
  type: string;
  value?: string;
  url?: string;
  label?: string;
  children?: MdNode[];
  position?: { start: { line: number; offset?: number }; end: { offset?: number } };
};

let siteParser: ReturnType<typeof createMarkdownProcessor> | undefined;

// WHY: Check the tree the site's own Markdown parser builds (GFM, with footnote
// bodies), so nothing the site renders as prose escapes these checks.
async function parseLikeTheSite(body: string): Promise<{ tree: MdNode; html: string }> {
  siteParser ??= createMarkdownProcessor({
    syntaxHighlight: false,
    smartypants: false,
    remarkPlugins: [() => (tree: unknown, file: { data: { astro?: { frontmatter?: Record<string, unknown> } } }) => {
      file.data.astro!.frontmatter!.mdast = tree;
    }],
  });
  const holder: Record<string, unknown> = {};
  const { code } = await (await siteParser).render(body, { frontmatter: holder });
  return { tree: holder.mdast as MdNode, html: code };
}

async function bodyProblems(body: string, bodyStartLine: number): Promise<string[]> {
  const out: string[] = [];
  const walk = (node: MdNode, inQuote: boolean, parent?: MdNode) => {
    // WHY: The raw source, not the parsed value: the parser drops backslash
    // escapes, and \[\[x\]\] is written to be shown, not linked.
    const raw = node.position ? body.slice(node.position.start.offset, node.position.end.offset) : '';
    const lineOf = (index: number) => bodyStartLine - 1 + node.position!.start.line + (raw.slice(0, index).match(/\n/g)?.length ?? 0);
    if (PHRASING_BLOCKS.has(node.type)) {
      // WHY: GFM splits prose into several inline nodes (an autolink inside [[www.x.com]]),
      // so match across adjacent text runs; a code span or other leaf ends a run.
      type Run = { start: number; raw: string };
      const segments: Run[][] = [[]];
      let last = node.position?.start.offset ?? 0;
      const collect = (n: MdNode) => {
        if (n.type === 'text' && n.position) {
          segments.at(-1)!.push({ start: n.position.start.offset!, raw: body.slice(n.position.start.offset, n.position.end.offset) });
          last = n.position.end.offset!;
        } else if (n.type === 'text') {
          segments.at(-1)!.push({ start: last, raw: n.value ?? '' });
        } else if (!n.children) {
          segments.push([]);
        }
        for (const c of n.children ?? []) collect(c);
      };
      for (const c of node.children ?? []) collect(c);
      for (const runs of segments) {
        const prose = runs.map((r) => r.raw).join('');
        for (const [re, kind] of OBSIDIAN_ONLY) {
          const m = new RegExp(re.source, 'g').exec(prose);
          if (!m) continue;
          let at = m.index;
          const run = runs.find((r) => (at < r.raw.length ? true : ((at -= r.raw.length), false)))!;
          const offset = run.start + at;
          const line = bodyStartLine - 1 + 1 + (body.slice(0, offset).match(/\n/g)?.length ?? 0);
          out.push(`line ${line}: Obsidian ${kind} (${m[0].slice(0, 60)}) won't render on the site`);
        }
      }
    }
    if (node.type === 'text' && node.position) {
      const report = (index: number, kind: string, match: string) => {
        out.push(`line ${lineOf(index)}: Obsidian ${kind} (${match.slice(0, 60)}) won't render on the site`);
      };
      if (inQuote && CALLOUT.test(raw)) report(0, 'callout', raw.split('\n')[0]);
      // WHY: Obsidian reads a block identifier only at the end of a block and after a space,
      // so a caret inside a footnote reference or in 2^10 stays prose.
      const id = BLOCK_ID.exec(raw);
      const at = id ? id.index + id[0].indexOf('^') : -1;
      const endsBlock = (parent?.type === 'paragraph' || parent?.type === 'heading') && parent.children?.at(-1) === node;
      if (id && endsBlock && /^\s?$/.test(body[node.position.start.offset! + at - 1] ?? '')) report(at, 'block identifier', id[0].trim());
    }
    const isLink = node.type === 'link' || (node.type === 'definition' && !node.label?.startsWith('^'));
    if (isLink && node.position && isNoteLink(node.url ?? '')) {
      out.push(`line ${lineOf(0)}: link to another note (${(node.url ?? '').slice(0, 60)}) would be a dead link on the site; link to its published URL instead`);
    }
    for (const child of node.children ?? []) walk(child, inQuote || node.type === 'blockquote', node);
  };
  const { tree, html } = await parseLikeTheSite(body);
  const comments = new Map<string, string>();
  const comment = (line: number | null, text: string) => comments.set(String(line), `${line === null ? '' : `line ${line}: `}HTML comment (${text.split('\n')[0].trim().slice(0, 60)}) is hidden in Obsidian but would be published in the page source and its Markdown copy; delete it`);
  const htmlNodes = (node: MdNode): MdNode[] => (node.type === 'html' ? [node] : (node.children ?? []).flatMap(htmlNodes));
  for (const node of htmlNodes(tree)) {
    const raw = body.slice(node.position!.start.offset, node.position!.end.offset);
    for (const offset of nodeCommentLines(node.value ?? raw)) comment(bodyStartLine - 1 + node.position!.start.line + offset, raw.split('\n')[offset]);
  }
  for (const { line, text } of commentLines(html, body, bodyStartLine)) if (!comments.has(String(line))) comment(line, text);
  out.push(...comments.values());
  walk(tree, false);
  return out;
}

// WHY: One YAML line per key. Text goes out as JSON strings, which YAML reads as
// double-quoted scalars, so a colon or # in a title can't change its meaning.
function frontmatterLine(key: string, value: unknown): string {
  if (DATES.has(key)) return `${key}: ${value}`;
  if (typeof value === 'number') return `${key}: ${value}`;
  if (Array.isArray(value)) return `${key}: [${value.map((v) => JSON.stringify(v)).join(', ')}]`;
  return `${key}: ${JSON.stringify(value)}`;
}

export async function convertNote(text: string, fileName: string): Promise<Imported> {
  const src = text.replace(/^﻿/, '').replace(/\r\n/g, '\n');
  const m = /^---\n([\s\S]*?)\n---\n?/.exec(src);
  if (!m) throw new Error(`${fileName}: no frontmatter; a Writing note starts with the vault's article properties`);
  // WHY: The core schema keeps dates as the text Obsidian wrote; the site checks them.
  const vault = (parse(m[1], { schema: 'core' }) ?? {}) as Record<string, unknown>;
  const problems: string[] = [];
  const slug = slugFromFileName(fileName);

  if (!slug) problems.push('the note name has no ASCII letters or digits, so it makes no URL slug; rename the note');
  if (vault.type !== 'article') problems.push('`type` must be `type: article`; only articles publish');
  const unknown = Object.keys(vault).filter((k) => k !== 'type' && !(SITE_KEYS as readonly string[]).includes(k));
  for (const k of unknown) problems.push(`\`${k}\` isn't a Writing property (misspelled?)`);
  for (const k of REQUIRED) if (blank(vault[k])) problems.push(`\`${k}\` is blank`);

  // WHY: A scalar or nested tag would otherwise be coerced or dropped, and with it an
  // ai-generated marker.
  const tagsOk = Array.isArray(vault.tags) && vault.tags.every((t) => typeof t === 'string' && t.trim());
  if (!tagsOk) problems.push('`tags` must be a list of text, one tag per line');
  // WHY: Obsidian compares tags trimmed and case-insensitively, so this does too.
  const tags = tagsOk ? (vault.tags as string[]).map((t) => t.trim()) : [];
  if (tags.some((t) => t.toLowerCase() === 'ai-generated')) problems.push('tagged `ai-generated`: an AI wrote this text, so rewrite it in your own words and remove the tag first');
  if (typeof vault.importance === 'string' && !blank(vault.importance)) problems.push('`importance` is saved as text; set the property type to Number in Obsidian');

  const site: Record<string, unknown> = {};
  for (const k of SITE_KEYS) {
    if (k === 'tags') site.tags = tags.filter((t) => !VAULT_ONLY_TAGS.has(t.toLowerCase()));
    else if (!blank(vault[k])) site[k] = vault[k];
  }

  // WHY: Skip schema errors already reported by the specialized checks so each problem appears once.
  const reported = new Set<string>([...REQUIRED.filter((k) => blank(vault[k])), ...(typeof vault.importance === 'string' ? ['importance'] : []), ...(tagsOk ? [] : ['tags'])]);
  const result = essaySchema.safeParse(site);
  if (!result.success) {
    for (const issue of result.error.issues) {
      const where = String(issue.path[0] ?? '');
      if (reported.has(where)) continue;
      problems.push(where && !issue.message.includes(`\`${where}\``) ? `\`${where}\`: ${issue.message}` : issue.message);
    }
  }

  const body = src.slice(m[0].length);
  problems.push(...(await bodyProblems(body, m[0].split('\n').length)));

  if (problems.length) throw new Error(`${fileName} can't be imported:\n${problems.map((p) => `  - ${p}`).join('\n')}`);

  const fm = [`# ${SOURCE_PREFIX}${JSON.stringify(fileName)}; edit it there and re-run scripts/import-essay.mjs`, ...SITE_KEYS.filter((k) => k in site).map((k) => frontmatterLine(k, site[k]))];
  return { slug, markdown: `---\n${fm.join('\n')}\n---\n${body}` };
}
