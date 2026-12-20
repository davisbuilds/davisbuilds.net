import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { syncFilm } from '../../src/lib/harnessviz';

const temps: string[] = [];
afterEach(() => {
  for (const t of temps.splice(0)) rmSync(t, { recursive: true, force: true });
});

const HEAD = '<link rel="canonical" href="https://example.com/film/"><meta property="og:image" content="https://example.com/film/film/share.png"><link rel="icon" href="data:image/svg+xml,%3Csvg%3E%3C/svg%3E"><link rel="preload" href="film/fonts/a.woff2" as="font" crossorigin><style>@font-face { src: url(film/fonts/a.woff2) format("woff2"); }</style>';
const BODY = '<a href="https://example.com/">home</a><canvas></canvas><script src="data.js"></script><script src="film/player.js"></script>';
const page = (head = HEAD, body = BODY) => `<!doctype html><html><head><meta charset="utf-8"><title>t</title>${head}</head><body>${body}</body></html>`;

function checkout(files: Record<string, string> = {}): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'harnessviz-src-'));
  temps.push(dir);
  const all: Record<string, string> = {
    'prototypes/film.html': page(),
    'prototypes/data.js': 'window.DATA = {"note":"talks over WebSocket","symbol":"from backends import (","quote":"call fetch(\\"x\\") here"};',
    'prototypes/film/player.js': 'document.querySelector("canvas").getContext("2d");',
    'prototypes/film/fonts/a.woff2': 'font',
    'prototypes/film/fonts/README.md': '# Fonts',
    'prototypes/other.html': '<p>another prototype</p>',
    'README.md': '# repo',
    ...files,
  };
  for (const [rel, text] of Object.entries(all)) {
    if (text === '') continue;
    mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    writeFileSync(path.join(dir, rel), text);
  }
  return dir;
}

function out(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'harnessviz-out-'));
  temps.push(dir);
  return path.join(dir, 'harnessviz');
}

describe('syncFilm', () => {
  it('writes the page as index.html beside its data bundle and its folder, and nothing else from the repository', () => {
    const publicDir = out();
    const { files } = syncFilm({ checkout: checkout(), publicDir });
    expect(files).toEqual(['data.js', 'film/fonts/README.md', 'film/fonts/a.woff2', 'film/player.js', 'index.html']);
    expect(readFileSync(path.join(publicDir, 'index.html'), 'utf8')).toBe(page());
    expect(existsSync(path.join(publicDir, 'other.html'))).toBe(false);
  });

  it('removes what an earlier sync wrote', () => {
    const publicDir = out();
    mkdirSync(path.join(publicDir, 'film'), { recursive: true });
    writeFileSync(path.join(publicDir, 'film/old.js'), 'old');
    syncFilm({ checkout: checkout(), publicDir });
    expect(existsSync(path.join(publicDir, 'film/old.js'))).toBe(false);
  });

  it('fails when a path the film is made of is missing', () => {
    for (const missing of ['prototypes/film.html', 'prototypes/data.js']) {
      expect(() => syncFilm({ checkout: checkout({ [missing]: '' }), publicDir: out() }), missing).toThrow(new RegExp(`${missing} is missing`));
    }
    const dir = checkout();
    rmSync(path.join(dir, 'prototypes/film'), { recursive: true });
    expect(() => syncFilm({ checkout: dir, publicDir: out() })).toThrow(/prototypes\/film\/ is missing/);
  });

  it('fails, writing nothing, when the page loads anything from another host', () => {
    const remote = [
      page(HEAD, `${BODY}<script src="https://cdn.example.com/lib.js"></script>`),
      page(`${HEAD}<link rel="stylesheet" href="//cdn.example.com/a.css">`),
      page(`${HEAD}<link rel="preconnect" href="https://fonts.example.com">`),
      page(`${HEAD}<style>body { background: url("https://img.example.com/a.png"); }</style>`),
      page(`${HEAD}<style>@import "https://fonts.example.com/css";</style>`),
      page(HEAD, `${BODY}<div style="background: URL(https://img.example.com/a.png)"></div>`),
      page(HEAD, `${BODY}<img srcset="film/fonts/a.woff2 1x, https://img.example.com/a.png 2x">`),
    ];
    for (const html of remote) {
      const publicDir = out();
      expect(() => syncFilm({ checkout: checkout({ 'prototypes/film.html': html }), publicDir }), html).toThrow(/another host/);
      expect(existsSync(publicDir)).toBe(false);
    }
  });

  it('fails when the page loads anything outside its own folder or not in the film', () => {
    expect(() => syncFilm({ checkout: checkout({ 'prototypes/film.html': page(HEAD, `${BODY}<script src="/app.js"></script>`) }), publicDir: out() })).toThrow(/outside its folder/);
    expect(() => syncFilm({ checkout: checkout({ 'prototypes/film.html': page(HEAD, `${BODY}<script src="film/../../app.js"></script>`) }), publicDir: out() })).toThrow(/outside its folder/);
    expect(() => syncFilm({ checkout: checkout({ 'prototypes/film.html': page(HEAD, `${BODY}<script src="other.html"></script>`) }), publicDir: out() })).toThrow(/"other.html", which is not part of the film/);
    expect(() => syncFilm({ checkout: checkout({ 'prototypes/film.html': page(HEAD, `${BODY}<script src="film/missing.js"></script>`) }), publicDir: out() })).toThrow(/not part of the film/);
  });

  it('reads a stylesheet in the film folder relative to itself', () => {
    const css = (rule: string) => ({ 'prototypes/film.html': page(`${HEAD}<link rel="stylesheet" href="film/film.css">`), 'prototypes/film/film.css': rule });
    expect(() => syncFilm({ checkout: checkout(css('@font-face { src: url(fonts/a.woff2); }')), publicDir: out() })).not.toThrow();
    expect(() => syncFilm({ checkout: checkout(css('@font-face { src: url(https://fonts.example.com/a.woff2); }')), publicDir: out() })).toThrow(/film\/film\.css loads .* from another host/);
    expect(() => syncFilm({ checkout: checkout(css('@font-face { src: url(../../a.woff2); }')), publicDir: out() })).toThrow(/film\/film\.css loads .* from outside its folder/);
  });

  it('fails when the page sets a base address, which changes what its relative addresses mean', () => {
    expect(() => syncFilm({ checkout: checkout({ 'prototypes/film.html': page(`<base href="https://example.com/">${HEAD}`) }), publicDir: out() })).toThrow(/<base>/);
  });

  it('fails when a script makes requests of its own', () => {
    for (const code of ['fetch("data.json")', 'new WebSocket(url)', 'import("./more.js")', 'navigator.sendBeacon(u, d)', 'new XMLHttpRequest()', 'new Worker("w.js")', 'importScripts("x.js")', 'new EventSource(u)']) {
      expect(() => syncFilm({ checkout: checkout({ 'prototypes/film/player.js': code }), publicDir: out() }), code).toThrow(/film\/player\.js makes requests of its own/);
    }
    expect(() => syncFilm({ checkout: checkout({ 'prototypes/film.html': page(HEAD, `${BODY}<script>fetch("x")</script>`) }), publicDir: out() })).toThrow(/an inline script in the page makes requests of its own/);
  });

  it('refuses a link inside the film folder', () => {
    const dir = checkout();
    symlinkSync(path.join(dir, 'README.md'), path.join(dir, 'prototypes/film/linked.md'));
    expect(() => syncFilm({ checkout: dir, publicDir: out() })).toThrow(/film\/linked\.md is not a plain file/);
  });
});
