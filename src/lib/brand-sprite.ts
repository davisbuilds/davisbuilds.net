import anthropic from '../assets/brands/anthropic.svg?raw';
import antigravity from '../assets/brands/antigravity-google.svg?raw';
import claudeCode from '../assets/brands/claude-code.svg?raw';
import codex from '../assets/brands/codex-openai.svg?raw';
import cursor from '../assets/brands/cursor.svg?raw';
import devin from '../assets/brands/devin.svg?raw';
import gemini from '../assets/brands/gemini.svg?raw';
import github from '../assets/brands/github.svg?raw';
import go from '../assets/brands/go.svg?raw';
import opencode from '../assets/brands/opencode.svg?raw';
import openai from '../assets/brands/openai.svg?raw';
import pi from '../assets/brands/pi.svg?raw';
import python from '../assets/brands/python.svg?raw';
import typescript from '../assets/brands/typescript.svg?raw';
import type { BrandId } from './brand-icons';

const files: Record<BrandId, string> = {
  'brand-github': github,
  'brand-codex': codex,
  'brand-claude-code': claudeCode,
  'brand-antigravity': antigravity,
  'brand-gemini': gemini,
  'brand-cursor': cursor,
  'brand-opencode': opencode,
  'brand-pi': pi,
  'brand-devin': devin,
  'brand-openai': openai,
  'brand-anthropic': anthropic,
  'brand-python': python,
  'brand-typescript': typescript,
  'brand-go': go,
};

const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
// WHY: Every symbol shares one document, and the source files reuse short ids
// such as "a"; scoping each id to its symbol keeps one mark's gradient or mask
// from drawing another's.
const scoped = (id: string, body: string) =>
  body.replace(/\bid="([^"]+)"/g, `id="${id}-$1"`).replace(/url\(#([^)]+)\)/g, `url(#${id}-$1)`).replace(/href="#([^"]+)"/g, `href="#${id}-$1"`);
export const BRAND_SYMBOLS = Object.entries(files).map(([id, svg]) => {
  const open = /<svg\b[^>]*>/.exec(svg)![0];
  const inner = svg.slice(svg.indexOf(open) + open.length, svg.lastIndexOf('</svg>')).replace(/<title>[\s\S]*?<\/title>/, '').trim();
  return { id: id as BrandId, viewBox: attr(open, 'viewBox')!, fill: attr(open, 'fill'), fillRule: attr(open, 'fill-rule') as 'evenodd' | 'nonzero' | undefined, body: scoped(id, inner) };
});

const markBox = (viewBox: string) => {
  const [, , w, h] = viewBox.trim().split(/[\s,]+/);
  return `0 0 ${w} ${h}`;
};

export const brandBox = (id: BrandId) => markBox(BRAND_SYMBOLS.find((s) => s.id === id)!.viewBox);
