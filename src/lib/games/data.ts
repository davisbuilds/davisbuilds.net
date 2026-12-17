import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { ImageMetadata } from 'astro';
import type { GamesData, SyncedGame } from './types.ts';

const GAMES_JSON = path.join(process.cwd(), 'src/generated/games/games.json');

export function loadGames(): GamesData {
  if (!existsSync(GAMES_JSON)) throw new Error('games data is missing: run `node scripts/sync-games.mjs` first');
  return JSON.parse(readFileSync(GAMES_JSON, 'utf8')) as GamesData;
}

export const movedSlugs = (): ReadonlySet<string> => new Set(loadGames().games.map((g) => g.run.slug));

const images = import.meta.glob<{ default: ImageMetadata }>('/src/generated/games/*/hero.{webp,png,jpg,jpeg,gif}', { eager: true });

export function gameImage(game: SyncedGame, file: string | null): ImageMetadata | null {
  if (!file) return null;
  return images[`/src/generated/games/${game.run.slug}/${file}`]?.default ?? null;
}
