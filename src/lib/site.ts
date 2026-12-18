const NAV = [
  { href: '/writing/', label: 'Writing', key: 'writing' },
  { href: '/guides/', label: 'Guides', key: 'guides' },
  { href: '/workshop/', label: 'Workshop', key: 'workshop' },
  { href: '/oneshots/', label: 'Oneshots', key: 'oneshots' },
  { href: '/games/', label: 'Games', key: 'games' },
  { href: '/now/', label: 'Now', key: 'now' },
] as const;

export const PAGES = [{ href: '/', label: 'Home', key: 'home' }, ...NAV] as const;

export type NavKey = (typeof PAGES)[number]['key'];

export type PaletteItem = { label: string; kind: string; href: string };

const SUBSTACK = 'https://davisbuilds.substack.com';
// WHY: Substack's own signup page: a link, not an embedded form, so pages make no
// third-party requests.
export const SUBSCRIBE_URL = `${SUBSTACK}/subscribe`;
export const EMAIL_HREF = 'mailto:davis@davisbuilds.net';

export const LINKS = [
  { label: 'GitHub', href: 'https://github.com/davisbuilds', icon: 'github' },
  { label: 'X', href: 'https://x.com/davis_builds', icon: 'x' },
  { label: 'Substack', href: SUBSTACK, icon: 'substack' },
  { label: 'LinkedIn', href: 'https://www.linkedin.com/in/nathaniel-davis-gee', icon: 'linkedin' },
  { label: 'Strava', href: 'https://www.strava.com/athletes/181121778', icon: 'strava' },
] as const;

export function basePaletteItems(): PaletteItem[] {
  return [
    ...PAGES.map((n) => ({ label: n.label, kind: 'page', href: n.href })),
    ...LINKS.filter((l) => l.label === 'GitHub' || l.label === 'Substack').map((l) => ({ label: l.label, kind: 'link', href: l.href })),
    { label: 'Replay intro', kind: 'intro', href: '/?intro' },
  ];
}
