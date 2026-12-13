import { readFileSync } from 'node:fs';
import path from 'node:path';
import { GAMES } from '../src/data/games.ts';
import { syncGames } from '../src/lib/games/sync.ts';
import { git, pinnedCheckout } from './lib/pinned-checkout.mjs';

const root = path.resolve(import.meta.dirname, '..');
const generatedDir = path.join(root, 'src/generated/games');
const publicDir = path.join(root, 'public/games');
const nodeModules = path.join(root, 'node_modules');

let kind, games;
if (process.env.DAVISBUILDS_GAMES) {
  const dir = path.resolve(root, process.env.DAVISBUILDS_GAMES);
  const fixtures = JSON.parse(readFileSync(path.join(dir, 'games.json'), 'utf8'));
  kind = 'fixtures';
  games = fixtures.games.map((g) => ({ ...g, dir: path.join(dir, g.slug), sha: 'f1'.repeat(20), updated: fixtures.updated }));
} else {
  kind = 'repository';
  games = GAMES.map((g) => {
    if (!/^[0-9a-f]{40}$/.test(g.sha)) throw new Error(`games: ${g.slug} needs a full 40-character commit SHA`);
    const dir = pinnedCheckout({ label: `games: ${g.slug}`, repo: g.repo, sha: g.sha, dir: path.join(root, '.cache/games', g.sha, g.slug) });
    return { ...g, dir, updated: git(dir, 'log', '-1', '--format=%cs') };
  });
}

const data = await syncGames({ kind, games, generatedDir, publicDir, nodeModules });
console.log(`games: ${data.games.length} from ${kind === 'repository' ? 'pinned repositories' : 'fixtures'}; ${data.games.filter((g) => g.clip).length} with clips`);
