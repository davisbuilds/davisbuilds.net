export const runHref = (slug: string, moved: ReadonlySet<string>) => (moved.has(slug) ? `/games/${slug}/` : `/oneshots/${slug}/`);

export const listedRuns = <T extends { slug: string }>(runs: T[], moved: ReadonlySet<string>) => runs.filter((r) => !moved.has(r.slug));
