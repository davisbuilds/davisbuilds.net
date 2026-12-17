export const BRAND_ICONS = {
  GitHub: 'brand-github',
  Codex: 'brand-codex',
  'Claude Code': 'brand-claude-code',
  Antigravity: 'brand-antigravity',
} as const;

type BrandName = keyof typeof BRAND_ICONS;

export const brandIconId = (name: string): string | null => (Object.hasOwn(BRAND_ICONS, name) ? BRAND_ICONS[name as BrandName] : null);
