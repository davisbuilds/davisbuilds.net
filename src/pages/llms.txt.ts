// WHY: Reuse the page inputs so /llms.txt lists only material the site publishes.
import type { APIContext } from 'astro';
import { getPublishedEssays } from '../lib/writing';
import { loadOneshots } from '../lib/oneshots/data';
import { loadGames, movedSlugs } from '../lib/games/data';
import { listedRuns } from '../lib/games/routes';
import { APPS, PARTS, repoUrl } from '../data/parts';
import { GUIDES } from '../data/guides';

// WHY: Text from essays and run manifests (contributed, untrusted) goes into
// Markdown, so its syntax characters are escaped: a summary can't add a link
// or break the list item around it.
const text = (s: string) => s.replace(/\s+/g, ' ').trim().replace(/[\\`*_{}[\]()<>#+!|~]/g, '\\$&');

export async function GET({ site }: APIContext) {
  const url = (p: string) => new URL(p, site).href;
  const essays = await getPublishedEssays();
  const { games } = loadGames();
  const runs = listedRuns(loadOneshots().runs, movedSlugs());
  const byDate = [...runs].sort((a, b) => b.date.localeCompare(a.date) || a.slug.localeCompare(b.slug));
  const lines = [
    '# Davis Gee',
    '',
    '> Davis Gee is an agent-native builder: he works with coding agents daily and builds the memory, skills, observability and evaluation tools around them. This site holds his essays, interactive guides, a test log of agent "oneshot" runs with playable demos, games that grew out of those runs, and the workshop of tools and apps he maintains.',
    '',
    'Essays are available as Markdown. Each run page records the model, the human turns and the wall-clock time.',
    '',
    '## Writing',
    '',
    ...(essays.length
      ? essays.map((e) => `- [${text(e.entry.data.title)}](${url(`/writing/${e.entry.id}.md`)}): ${text(e.entry.data.description)}`)
      : ['- No essays are published yet.']),
    '',
    '## Guides',
    '',
    ...GUIDES.map((g) => `- [${text(g.title)}](${url(`/guides/${g.slug}/`)}): ${text(g.description)}`),
    '',
    '## Games',
    '',
    ...(games.length
      ? games.map((g) => `- [${text(g.run.title)}](${url(`/games/${g.run.slug}/`)}): ${text(g.run.summary)} [Source](${g.repo})`)
      : ['- No games are published yet.']),
    '',
    '## Oneshots',
    '',
    ...byDate.map((r) => `- [${text(r.title)}](${url(`/oneshots/${r.slug}/`)}): ${text(r.summary)}`),
    '',
    '## Workshop',
    '',
    `- [Workshop](${url('/workshop/')}): schematics of the main parts, the parts list with GitHub dates, and the applications built on them`,
    ...PARTS.map((p) => `- [${text(p.repo)}](${repoUrl(p.repo)}): ${text(p.function)}`),
    ...APPS.map((a) => {
      const href = a.url ?? (a.repo ? repoUrl(a.repo) : undefined);
      const name = href ? `[${text(a.name)}](${href})` : `${text(a.name)} (${text(a.kind)})`;
      const source = a.url && a.repo ? ` [Source](${repoUrl(a.repo)})` : '';
      return `- ${name}: ${text(a.description)}${source}`;
    }),
    '',
    '## Pages',
    '',
    `- [Home](${url('/')}): who Davis is, live readouts with their sources, and the newest runs and essays`,
    `- [Writing](${url('/writing/')}): the essay register, with each essay's status and confidence`,
    `- [Guides](${url('/guides/')}): interactive guides with live demos and their sources`,
    `- [Oneshots](${url('/oneshots/')}): every run, its headline numbers and the autonomy plot`,
    `- [Games](${url('/games/')}): games that grew out of oneshot runs, playable in the browser`,
    `- [Now](${url('/now/')}): what Davis is focused on currently`,
    `- [RSS feed](${url('/rss.xml')}): published essays`,
    '',
  ];
  return new Response(lines.join('\n'), { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}
