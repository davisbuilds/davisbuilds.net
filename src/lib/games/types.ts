import type { SyncedRun } from '../oneshots/types.ts';

export type SyncedGame = {
  run: SyncedRun;
  repo: string;
  sha: string;
  updated: string;
  play: string;
  length: string;
  tagline: string;
  clip: string | null;
};

export type GamesData = { source: { kind: 'repository' | 'fixtures' }; games: SyncedGame[] };
