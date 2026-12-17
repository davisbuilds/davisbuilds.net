const BRAND_IDS = [
  'brand-github',
  'brand-codex',
  'brand-claude-code',
  'brand-antigravity',
  'brand-gemini',
  'brand-cursor',
  'brand-opencode',
  'brand-pi',
  'brand-devin',
  'brand-openai',
  'brand-anthropic',
  'brand-python',
  'brand-typescript',
  'brand-go',
] as const;

export type BrandId = (typeof BRAND_IDS)[number];

const EXACT: Record<string, BrandId> = {
  GitHub: 'brand-github',
  Python: 'brand-python',
  TypeScript: 'brand-typescript',
  Go: 'brand-go',
  Pi: 'brand-pi',
};

const LEADING: [RegExp, BrandId][] = [
  [/^Codex\b/, 'brand-codex'],
  [/^Claude Code\b/, 'brand-claude-code'],
  [/^Antigravity\b/, 'brand-antigravity'],
  [/^Gemini\b/, 'brand-gemini'],
  [/^Cursor\b/, 'brand-cursor'],
  [/^OpenCode\b/, 'brand-opencode'],
  [/^Devin\b/, 'brand-devin'],
  [/^(ChatGPT|GPT)\b/, 'brand-openai'],
  [/^(Claude|Fable)\b/, 'brand-anthropic'],
];

export const HARNESS_BRANDS: readonly BrandId[] = ['brand-codex', 'brand-claude-code', 'brand-antigravity', 'brand-gemini', 'brand-cursor', 'brand-opencode', 'brand-pi'];

export const brandIds = (labels: readonly string[]): BrandId[] => [...new Set(labels.map(brandIconId).filter((id) => id !== null))];

export function brandIconId(label: string): BrandId | null {
  if (Object.hasOwn(EXACT, label)) return EXACT[label];
  return LEADING.find(([re]) => re.test(label))?.[1] ?? null;
}

export const MARKED_DETAILS: ReadonlySet<string> = new Set(['Model', 'Harness']);
