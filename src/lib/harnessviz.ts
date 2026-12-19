import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parse, type DefaultTreeAdapterMap } from 'parse5';
import { isRemote } from './oneshots/files.ts';

type Element = DefaultTreeAdapterMap['element'];
type ParentNode = DefaultTreeAdapterMap['parentNode'];
type SyncFilmOptions = { checkout: string; publicDir: string };

const PAGE = 'prototypes/film.html';
const DATA = 'prototypes/data.js';
const FOLDER = 'prototypes/film';

const LOAD_RELS = new Set(['stylesheet', 'preload', 'modulepreload', 'prefetch', 'preconnect', 'dns-prefetch', 'icon', 'shortcut', 'apple-touch-icon', 'manifest']);
const URL_ATTRS: Record<string, string[]> = {
  script: ['src'], img: ['src', 'srcset'], source: ['src', 'srcset'], audio: ['src'], video: ['src', 'poster'],
  track: ['src'], iframe: ['src'], embed: ['src'], object: ['data'], input: ['src'],
};
const CSS_URL_RE = /url\(\s*(['"]?)([^'")]+)\1\s*\)|@import\s+(['"])([^'"]+)\3/gi;
const REQUEST_RE = /\b(?:fetch|importScripts|sendBeacon)\s*\(|\bimport\s*\(|\bnew\s+(?:Shared)?Worker\s*\(|\bnew\s+(?:WebSocket|EventSource)\s*\(|\bXMLHttpRequest\b/;
// WHY: data.js is mostly JSON whose strings quote upstream code ("from x import ("),
// so double-quoted strings are dropped before looking for request calls.
const makesRequests = (code: string) => REQUEST_RE.test(code.replace(/"(?:[^"\\\n]|\\.)*"/g, '""'));

const fail = (message: string): never => {
  throw new Error(`harnessviz: ${message}`);
};

function plainFile(abs: string, rel: string): void {
  if (!existsSync(abs)) fail(`${rel} is missing; the film is ${PAGE}, ${FOLDER}/ and ${DATA}`);
  if (!lstatSync(abs).isFile()) fail(`${rel} is not a plain file`);
}

function folderFiles(root: string, rel = ''): string[] {
  return readdirSync(path.join(root, rel)).sort().flatMap((name) => {
    const r = rel ? `${rel}/${name}` : name;
    const st = lstatSync(path.join(root, r));
    if (st.isDirectory()) return folderFiles(root, r);
    if (!st.isFile()) fail(`film/${r} is not a plain file`);
    return [r];
  });
}

function* elements(node: ParentNode): Generator<Element> {
  for (const child of node.childNodes) {
    if (!('tagName' in child)) continue;
    yield child;
    if (child.tagName === 'template') yield* elements((child as DefaultTreeAdapterMap['template']).content);
    yield* elements(child);
  }
}

const textOf = (el: Element) => el.childNodes.map((n) => (n.nodeName === '#text' ? (n as DefaultTreeAdapterMap['textNode']).value : '')).join('');
const cssRefs = (css: string) => [...css.matchAll(CSS_URL_RE)].map((m) => (m[2] ?? m[4]).trim());

function pageLoads(html: string): { refs: string[]; scripts: string[] } {
  const refs: string[] = [];
  const scripts: string[] = [];
  for (const el of elements(parse(html))) {
    const attr = (name: string) => el.attrs.find((a) => a.name === name)?.value;
    if (el.tagName === 'base') fail('the page sets a <base>, which changes what its relative addresses mean');
    if (el.tagName === 'style') refs.push(...cssRefs(textOf(el)));
    if (el.tagName === 'script' && attr('src') === undefined) scripts.push(textOf(el));
    const style = attr('style');
    if (style) refs.push(...cssRefs(style));
    if (el.tagName === 'link') {
      const rels = (attr('rel') ?? '').toLowerCase().split(/\s+/);
      if (rels.some((r) => LOAD_RELS.has(r))) refs.push(attr('href') ?? '');
    }
    for (const name of URL_ATTRS[el.tagName] ?? []) {
      const value = attr(name);
      if (value === undefined) continue;
      if (name === 'srcset') refs.push(...value.split(',').map((c) => c.trim().split(/\s+/)[0]).filter(Boolean));
      else refs.push(value.trim());
    }
  }
  return { refs, scripts };
}

function checkRef(ref: string, served: Set<string>, from = 'index.html'): void {
  if (ref === '' || /^data:/i.test(ref)) return;
  const what = from === 'index.html' ? 'the page' : from;
  if (isRemote(ref)) fail(`${what} loads "${ref}" from another host`);
  const target = ref.replace(/[?#].*$/, '');
  if (target.startsWith('/')) fail(`${what} loads "${ref}" from outside its folder`);
  const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(from), target));
  if (resolved === '..' || resolved.startsWith('../')) fail(`${what} loads "${ref}" from outside its folder`);
  if (!served.has(resolved)) fail(`${what} loads "${ref}", which is not part of the film`);
}

export function syncFilm({ checkout, publicDir }: SyncFilmOptions): { files: string[]; bytes: number } {
  plainFile(path.join(checkout, PAGE), PAGE);
  plainFile(path.join(checkout, DATA), DATA);
  const folder = path.join(checkout, FOLDER);
  if (!existsSync(folder) || !lstatSync(folder).isDirectory()) fail(`${FOLDER}/ is missing; the film is ${PAGE}, ${FOLDER}/ and ${DATA}`);

  const copies = new Map<string, string>([
    ['index.html', PAGE],
    ['data.js', DATA],
    ...folderFiles(folder).map((f): [string, string] => [`film/${f}`, `${FOLDER}/${f}`]),
  ]);
  const bytes = new Map([...copies].map(([to, from]) => [to, readFileSync(path.join(checkout, from))]));
  const served = new Set(copies.keys());

  const { refs, scripts } = pageLoads(bytes.get('index.html')!.toString('utf8'));
  for (const ref of refs) checkRef(ref, served);
  for (const script of scripts) if (makesRequests(script)) fail('an inline script in the page makes requests of its own');
  for (const [to, buf] of bytes) {
    if (to.endsWith('.js') && makesRequests(buf.toString('utf8'))) fail(`${to} makes requests of its own`);
    if (to.endsWith('.css')) for (const ref of cssRefs(buf.toString('utf8'))) checkRef(ref, served, to);
  }

  rmSync(publicDir, { recursive: true, force: true });
  for (const [to, buf] of bytes) {
    mkdirSync(path.dirname(path.join(publicDir, to)), { recursive: true });
    writeFileSync(path.join(publicDir, to), buf);
  }
  return { files: [...bytes.keys()].sort(), bytes: [...bytes.values()].reduce((n, b) => n + b.length, 0) };
}
