import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const rel = (file: string) => path.relative(ROOT, file).split(path.sep).join('/');

const CODE = /\.(ts|mts|cts|mjs|cjs|js|astro)$/;
const SKIP_DIRS = new Set(['node_modules', 'generated', 'content', 'fixtures']);
const ROOT_FILES = ['astro.config.mjs', 'playwright.config.ts', 'vitest.config.ts'];
const TEXT_REFERENCES = ['package.json', 'AGENTS.md', 'README.md', '.github'];

const ENTRY_POINTS = [/^src\/pages\//, /^src\/middleware\.ts$/, /^src\/content\.config\.ts$/, /^tests\//, /\.config\.(ts|mjs)$/, /\.spec\.ts$/, /\.test\.mjs$/];
const FRAMEWORK_EXPORTS = new Set(['GET', 'getStaticPaths', 'onRequest', 'collections']);

const EXPORT_EXCEPTIONS = new Set<string>([]);
// WHY: Owner-run commands that the private operations runbook documents.
const FILE_EXCEPTIONS = new Set<string>(['scripts/lighthouse.mjs', 'scripts/telemetry/upload.mjs', 'scripts/verify-deploy.mjs']);
// WHY: statusSlug builds this from the status "in progress".
const CLASS_EXCEPTIONS = new Set<string>(['in-progress']);
// WHY: intro.ts reads these through v(name), which builds each `--` name at runtime.
const PROPERTY_EXCEPTIONS = new Set<string>(['--sheet', '--agent-hi']);
// WHY: astro check loads @astrojs/check and typescript itself; @types/node is ambient.
const DEPENDENCY_EXCEPTIONS = new Set<string>(['@astrojs/check', 'typescript', '@types/node']);

function walk(dir: string, keep: (name: string) => boolean): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name.startsWith('.') && entry.name !== '.github') return [];
    if (SKIP_DIRS.has(entry.name)) return [];
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return walk(full, keep);
    return keep(entry.name) ? [full] : [];
  });
}

const codeFiles = [
  ...['src', 'scripts', 'tests'].flatMap((d) => walk(path.join(ROOT, d), (n) => CODE.test(n) && !n.endsWith('.d.ts') && !n.endsWith('.d.cts'))),
  ...ROOT_FILES.map((f) => path.join(ROOT, f)),
].filter((f) => f !== fileURLToPath(import.meta.url)).sort();
const read = new Map(codeFiles.map((f) => [f, readFileSync(f, 'utf8')]));
const textReferences = TEXT_REFERENCES.flatMap((name) => {
  const full = path.join(ROOT, name);
  return name === '.github' ? walk(full, () => true) : existsSync(full) ? [full] : [];
}).map((f) => readFileSync(f, 'utf8'));

const sourceFiles = codeFiles.filter((f) => ['src/', 'scripts/'].some((d) => rel(f).startsWith(d)));
const styleSheets = walk(path.join(ROOT, 'src'), (n) => n.endsWith('.css')).map((f) => readFileSync(f, 'utf8'));
const styleBlocks = (text: string) => [...text.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)];
const astroStyles = codeFiles.filter((f) => f.endsWith('.astro')).flatMap((f) => styleBlocks(read.get(f)!).map((m) => m[1]));
const css = [...styleSheets, ...astroStyles].map((s) => s.replace(/\/\*[\s\S]*?\*\//g, '')).join('\n');
const markup = sourceFiles.filter((f) => rel(f).startsWith('src/')).map((f) => styleBlocks(read.get(f)!).reduce((text, m) => text.split(m[0]).join(''), read.get(f)!)).join('\n');

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const word = (name: string) => new RegExp(`(?<![\\w$-])${escape(name)}(?![\\w$-])`);

function exportsOf(content: string): string[] {
  const names = new Set<string>();
  for (const m of content.matchAll(/export\s+(?:default\s+)?(?:async\s+)?(?:function\*?|const|let|var|class|enum|type|interface)\s+([\w$]+)/g)) names.add(m[1]);
  for (const m of content.matchAll(/export\s+(?:type\s+)?\{([^}]+)\}/g)) {
    for (const item of m[1].split(',')) {
      const name = item.trim().split(/\s+as\s+/).pop()?.replace(/^type\s+/, '').trim();
      if (name && /^[\w$]+$/.test(name)) names.add(name);
    }
  }
  return [...names];
}

function specifiers(content: string): string[] {
  return [
    ...content.matchAll(/\b(?:import|export)\b[^'"`;]*?\bfrom\s*['"]([^'"]+)['"]/g),
    ...content.matchAll(/\bimport\s*['"]([^'"]+)['"]/g),
    ...content.matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g),
    ...content.matchAll(/\brequire\(\s*['"]([^'"]+)['"]\s*\)/g),
  ].map((m) => m[1].replace(/\?.*$/, ''));
}

function resolve(specifier: string, from: string): string | null {
  if (!specifier.startsWith('.')) return null;
  const base = path.resolve(path.dirname(from), specifier);
  const stem = base.replace(/\.(js|mjs|cjs)$/, '');
  const tries = [base, ...['.ts', '.mts', '.cts', '.mjs', '.cjs', '.js', '.astro'].flatMap((ext) => [stem + ext, path.join(base, `index${ext}`)])];
  return tries.find((t) => read.has(t)) ?? null;
}

const report = (what: string, where: string, items: string[]) =>
  `${items.length} ${what}; remove them or add them to ${where}:\n${items.map((i) => `  ${i}`).join('\n')}`;

describe('dead code', () => {
  it('uses every export somewhere', () => {
    const unused = sourceFiles.flatMap((file) => {
      const isPage = rel(file).startsWith('src/pages/') || /^src\/(middleware|content\.config)\.ts$/.test(rel(file));
      return exportsOf(read.get(file)!)
        .filter((name) => !(isPage && FRAMEWORK_EXPORTS.has(name)))
        .filter((name) => !EXPORT_EXCEPTIONS.has(`${rel(file)}::${name}`))
        .filter((name) => (read.get(file)!.match(new RegExp(word(name).source, 'g')) ?? []).length < 2)
        .filter((name) => ![...read].some(([other, text]) => other !== file && word(name).test(text)))
        .map((name) => `${rel(file)}::${name}`);
    });
    expect(unused, report('unreferenced exports', 'EXPORT_EXCEPTIONS', unused)).toEqual([]);
  });

  it('imports or runs every source file', () => {
    const imported = new Set<string>();
    for (const [file, text] of read) {
      for (const s of specifiers(text)) {
        const target = resolve(s, file);
        if (target && target !== file) imported.add(target);
      }
    }
    const mentioned = (file: string) => textReferences.some((t) => t.includes(rel(file)));
    const orphans = sourceFiles
      .filter((f) => !imported.has(f) && !mentioned(f))
      .map(rel)
      .filter((r) => !ENTRY_POINTS.some((re) => re.test(r)) && !FILE_EXCEPTIONS.has(r));
    expect(orphans, report('orphaned files', 'FILE_EXCEPTIONS', orphans)).toEqual([]);
    const stale = [...FILE_EXCEPTIONS].filter((r) => !read.has(path.join(ROOT, r)) || imported.has(path.join(ROOT, r)) || mentioned(path.join(ROOT, r)));
    expect(stale, 'FILE_EXCEPTIONS lists files that are gone or now referenced').toEqual([]);
  });

  it('uses every class the stylesheets style', () => {
    const preludes = [...css.matchAll(/([^{};]+)\{/g)].map((m) => m[1]).filter((p) => !p.trim().startsWith('@'));
    const classes = new Set(preludes.flatMap((p) => [...p.replace(/\[[^\]]*\]/g, '').matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)].map((m) => m[1])));
    const unused = [...classes].filter((c) => !CLASS_EXCEPTIONS.has(c) && !word(c).test(markup)).sort();
    expect(unused, report('unused classes', 'CLASS_EXCEPTIONS', unused)).toEqual([]);
    const stale = [...CLASS_EXCEPTIONS].filter((c) => !classes.has(c) || word(c).test(markup));
    expect(stale, 'CLASS_EXCEPTIONS lists classes that are unstyled or now named in source').toEqual([]);
  });

  it('uses every custom property the stylesheets define', () => {
    const defined = new Set([...css.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));
    const everything = [css, ...read.values()].join('\n');
    const used = (p: string) => new RegExp(`${escape(p)}(?![\\w-])(?!\\s*:)`).test(everything);
    const unused = [...defined].filter((p) => !PROPERTY_EXCEPTIONS.has(p) && !used(p)).sort();
    expect(unused, report('unused custom properties', 'PROPERTY_EXCEPTIONS', unused)).toEqual([]);
    const stale = [...PROPERTY_EXCEPTIONS].filter((p) => !defined.has(p) || used(p));
    expect(stale, 'PROPERTY_EXCEPTIONS lists properties that are undefined or now used by name').toEqual([]);
  });

  it('uses every dependency in package.json', () => {
    const pkg = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as {
      dependencies?: Record<string, string>; devDependencies?: Record<string, string>; scripts?: Record<string, string>;
    };
    const scripts = Object.values(pkg.scripts ?? {}).join('\n');
    const code = [...read.values()].join('\n');
    const unused = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })
      .filter((dep) => !DEPENDENCY_EXCEPTIONS.has(dep))
      .filter((dep) => !new RegExp(`['"]${escape(dep)}(/[^'"]*)?['"]`).test(code) && !word(dep).test(scripts))
      .sort();
    expect(unused, report('unused dependencies', 'DEPENDENCY_EXCEPTIONS', unused)).toEqual([]);
  });
});
