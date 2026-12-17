import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { confinedFile } from '../oneshots/files.ts';
import { RunError } from '../oneshots/manifest.ts';
import { stageRun, writeStaged, type RunLayout } from '../oneshots/sync.ts';
import type { GamesData } from './types.ts';

export const MAX_CLIP_BYTES = 4 * 1024 * 1024;
const CLIP = 'preview/clip.mp4';
const GAMES_LAYOUT: RunLayout = { section: 'games', pathInRepo: () => '' };

export type GameSource = { slug: string; dir: string; repo: string; sha: string; updated: string; play: string; length: string; tagline: string };

type SyncGamesOptions = {
  kind: GamesData['source']['kind'];
  games: GameSource[];
  generatedDir: string;
  publicDir: string;
  nodeModules: string;
};

function readClip(dir: string, slug: string): Buffer | null {
  if (!existsSync(path.join(dir, CLIP))) return null;
  const bytes = readFileSync(confinedFile(dir, CLIP, slug, 'clip'));
  if (bytes.length > MAX_CLIP_BYTES) throw new RunError(slug, `clip is larger than ${MAX_CLIP_BYTES / 1024 / 1024} MB`);
  if (bytes.subarray(4, 8).toString('latin1') !== 'ftyp') throw new RunError(slug, 'clip is not an MP4');
  return bytes;
}

export async function syncGames(opts: SyncGamesOptions): Promise<GamesData> {
  const staged = [];
  for (const game of opts.games) {
    if (path.basename(game.dir) !== game.slug) throw new RunError(game.slug, `checkout directory "${path.basename(game.dir)}" does not match the slug`);
    const source = { kind: opts.kind, repo: game.repo, sha: game.sha };
    const run = await stageRun(path.dirname(game.dir), game.slug, { releases: new Map(), source, nodeModules: opts.nodeModules }, GAMES_LAYOUT);
    staged.push({ game, run, clip: readClip(game.dir, game.slug) });
  }

  writeStaged(staged.map((s) => s.run), opts.generatedDir, opts.publicDir);
  for (const { game, clip } of staged) {
    if (!clip) continue;
    mkdirSync(path.join(opts.publicDir, game.slug), { recursive: true });
    writeFileSync(path.join(opts.publicDir, game.slug, 'clip.mp4'), clip);
  }
  const data: GamesData = {
    source: { kind: opts.kind },
    games: staged.map(({ game, run, clip }) => ({
      run: run.run,
      repo: game.repo,
      sha: game.sha,
      updated: game.updated,
      play: game.play,
      length: game.length,
      tagline: game.tagline,
      clip: clip ? `/games/${game.slug}/clip.mp4` : null,
    })),
  };
  mkdirSync(opts.generatedDir, { recursive: true });
  writeFileSync(path.join(opts.generatedDir, 'games.json'), JSON.stringify(data, null, 2));
  return data;
}
