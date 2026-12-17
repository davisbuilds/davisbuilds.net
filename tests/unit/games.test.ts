import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { MAX_CLIP_BYTES, syncGames, type GameSource } from '../../src/lib/games/sync';
import { listedRuns, runHref } from '../../src/lib/games/routes';
import { plotPoints } from '../../src/lib/oneshots/stats';
import type { SyncedRun } from '../../src/lib/oneshots/types';

const NODE_MODULES = path.resolve('node_modules');
const WEBP = readFileSync(path.resolve('tests/fixtures/oneshots/runs/fixture-demo/preview/hero.webp'));
const MP4 = readFileSync(path.resolve('tests/fixtures/games/fixture-game/preview/clip.mp4'));
const PAGE = '<!doctype html><html><head><meta charset="utf-8"><title>t</title></head><body><p>ok</p></body></html>';
const SHA = 'a'.repeat(40);

const temps: string[] = [];
afterEach(() => {
  for (const t of temps.splice(0)) rmSync(t, { recursive: true, force: true });
});

const manifest = (slug: string) => `schema = 1
slug = "${slug}"
title = "Game ${slug}"
summary = "A generated test game."
date = 2026-11-11
kind = "long-horizon"
medium = ["web", "game"]
hero = "preview/hero.webp"
entry = "index.html"

[agent]
model = "Claude Fable 5.2"
harness = "test"

[run]
brief = "brief.md"
human_turns = 1
wall_clock_minutes = 60
log = "process/PROGRESS.md"
`;

function makeGame(slug: string, files: Record<string, string | Buffer> = {}) {
  const root = mkdtempSync(path.join(tmpdir(), 'games-test-'));
  temps.push(root);
  const all: Record<string, string | Buffer> = {
    'run.toml': manifest(slug),
    'index.html': PAGE,
    'brief.md': 'Make a game.\n',
    'process/PROGRESS.md': '# Progress\n',
    'preview/hero.webp': WEBP,
    'preview/clip.mp4': MP4,
    ...files,
  };
  const dir = path.join(root, 'checkout', slug);
  for (const [rel, body] of Object.entries(all)) {
    const abs = path.join(dir, rel);
    mkdirSync(path.dirname(abs), { recursive: true });
    writeFileSync(abs, body);
  }
  const source: GameSource = { slug, dir, repo: `https://github.com/example/${slug}`, sha: SHA, updated: '2026-12-12', play: 'Browser', length: '3 levels', tagline: 'Clear the board.' };
  return { root, source, out: { generatedDir: path.join(root, 'generated'), publicDir: path.join(root, 'public') } };
}

describe('syncGames', () => {
  it('serves the demo and clip under /games/ and links the repository root', async () => {
    const { source, out } = makeGame('arcade');
    const data = await syncGames({ kind: 'fixtures', games: [source], nodeModules: NODE_MODULES, ...out });
    const [game] = data.games;
    expect(game.run.demo?.src).toBe('/games/arcade/files/index.html');
    expect(existsSync(path.join(out.publicDir, 'arcade/files/index.html'))).toBe(true);
    expect(game.clip).toBe('/games/arcade/clip.mp4');
    expect(readFileSync(path.join(out.publicDir, 'arcade/clip.mp4'))).toEqual(MP4);
    expect(game.run.links.tree).toBe(`https://github.com/example/arcade/tree/${SHA}`);
    expect(game.run.links.brief).toBe(`https://github.com/example/arcade/blob/${SHA}/brief.md`);
    expect([game.repo, game.sha, game.updated, game.play, game.length, game.tagline]).toEqual([source.repo, SHA, '2026-12-12', 'Browser', '3 levels', 'Clear the board.']);
    expect(JSON.parse(readFileSync(path.join(out.generatedDir, 'games.json'), 'utf8'))).toEqual(data);
  });

  it('accepts a game with no clip', async () => {
    const { source, out } = makeGame('quiet');
    rmSync(path.join(source.dir, 'preview/clip.mp4'));
    const [game] = (await syncGames({ kind: 'fixtures', games: [source], nodeModules: NODE_MODULES, ...out })).games;
    expect(game.clip).toBeNull();
  });

  it('refuses a clip that is not an MP4 or is too large, and writes nothing', async () => {
    for (const [name, clip, reason] of [
      ['fake', Buffer.from('<!doctype html><script>alert(1)</script>'), /not an MP4/],
      ['huge', Buffer.concat([MP4, Buffer.alloc(MAX_CLIP_BYTES)]), /larger than/],
    ] as const) {
      const { source, out } = makeGame(name, { 'preview/clip.mp4': clip });
      await expect(syncGames({ kind: 'fixtures', games: [source], nodeModules: NODE_MODULES, ...out })).rejects.toThrow(reason);
      expect(existsSync(out.generatedDir)).toBe(false);
      expect(existsSync(out.publicDir)).toBe(false);
    }
  });

  it('refuses a checkout whose directory does not match its slug', async () => {
    const { source, out } = makeGame('arcade');
    await expect(syncGames({ kind: 'fixtures', games: [{ ...source, slug: 'other' }], nodeModules: NODE_MODULES, ...out })).rejects.toThrow(/other/);
  });
});

describe('moved runs', () => {
  const run = (slug: string): SyncedRun => ({ slug, title: slug, agent: { model: 'M' }, humanTurns: 1, wallClockMinutes: 30 } as SyncedRun);
  const moved = new Set(['arcade']);

  it('link to their game page while other runs keep their run page', () => {
    expect(runHref('arcade', moved)).toBe('/games/arcade/');
    expect(runHref('film', moved)).toBe('/oneshots/film/');
  });

  it('leave the run list but keep their plot point', () => {
    const runs = [run('arcade'), run('film')];
    expect(listedRuns(runs, moved).map((r) => r.slug)).toEqual(['film']);
    expect(plotPoints(runs, moved).map((p) => [p.slug, p.href])).toEqual([['arcade', '/games/arcade/'], ['film', '/oneshots/film/']]);
  });
});
