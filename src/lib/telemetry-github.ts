import { firstWeekDays, weekStarts, type WeeklySeries } from './telemetry-schema.ts';

// WHY: Contribution totals omit private repository detail and search may be incomplete, so count the viewer’s merged pull requests directly.

export type MergedPullRequestPage = {
  nodes: Array<{ id: string; mergedAt: string | null; updatedAt: string }>;
  pageInfo: { hasNextPage: boolean; endCursor: string | null };
};

// WHY: Pages must come most recently updated first. Merging updates a pull request,
// so once a whole page was last updated before the window, nothing after it
// can have merged inside the window.
export async function countMergedPullRequests(
  fetchPage: (cursor: string | null) => Promise<MergedPullRequestPage>,
  from: number,
  to: number,
  maxPages = 100,
): Promise<number> {
  const seen = new Set<string>();
  const cursors = new Set<string>();
  let cursor: string | null = null;
  let lastUpdated = Infinity;
  let count = 0;
  for (let pages = 0; ; pages++) {
    if (pages === maxPages) throw new Error(`merged pull requests: more than ${maxPages} pages`);
    const { nodes, pageInfo } = await fetchPage(cursor);
    for (const pr of nodes) {
      if (seen.has(pr.id)) throw new Error(`merged pull requests: ${pr.id} appeared twice`);
      seen.add(pr.id);
      const updated = Date.parse(pr.updatedAt);
      if (!(updated <= lastUpdated)) throw new Error('merged pull requests: pages are not in most-recently-updated order');
      lastUpdated = updated;
      if (!pr.mergedAt) throw new Error(`merged pull requests: ${pr.id} has no merge time`);
      const merged = Date.parse(pr.mergedAt);
      if (merged >= from && merged <= to) count++;
    }
    if (!pageInfo.hasNextPage || lastUpdated < from) return count;
    if (!pageInfo.endCursor || cursors.has(pageInfo.endCursor)) throw new Error('merged pull requests: the next-page cursor is missing or repeated');
    cursors.add(pageInfo.endCursor);
    cursor = pageInfo.endCursor;
  }
}

export type CalendarWeek = { firstDay: string; contributionDays: Array<{ contributionCount: number }> };

/**
 * GitHub's contribution calendar as the published weekly series, after
 * checking it has the shape the series promises: its first day, then the
 * Sunday-to-Saturday weeks after it, each whole but the first and last.
 */
export function weeklySeries(weeks: CalendarWeek[]): WeeklySeries {
  if (weeks.length === 0) throw new Error('weekly calendar: no weeks');
  const start = weeks[0].firstDay;
  const starts = weekStarts(start, weeks.length);
  weeks.forEach((w, i) => {
    if (w.firstDay !== starts[i]) throw new Error(`weekly calendar: week ${i} starts ${w.firstDay}, expected ${starts[i]}`);
    const days = w.contributionDays.length;
    const full = i === 0 ? firstWeekDays(start) : 7;
    if (i === weeks.length - 1 ? days < 1 || days > full : days !== full) {
      throw new Error(`weekly calendar: week ${i} has ${days} days, expected ${i === weeks.length - 1 ? `1 to ${full}` : full}`);
    }
  });
  return { bucket: 'week', start, counts: weeks.map((w) => w.contributionDays.reduce((n, d) => n + d.contributionCount, 0)) };
}
