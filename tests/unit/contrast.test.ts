import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (file: string) => readFileSync(path.join(ROOT, file), 'utf8');

type Rule = { selector: string; decls: Map<string, string> };
type RGBA = [number, number, number, number];

function rules(css: string): Rule[] {
  const out: Rule[] = [];
  const stack: string[] = [];
  let buf = '';
  for (const ch of css.replace(/\/\*[\s\S]*?\*\//g, '')) {
    if (ch === '{') {
      stack.push(buf.trim());
      buf = '';
    } else if (ch === '}') {
      const selector = stack.pop() ?? '';
      const decls = new Map<string, string>();
      for (const d of buf.split(';')) {
        const i = d.indexOf(':');
        if (i > 0) decls.set(d.slice(0, i).trim(), d.slice(i + 1).trim());
      }
      if (decls.size && !selector.startsWith('@')) out.push({ selector, decls });
      buf = '';
    } else buf += ch;
  }
  return out;
}

const tokenRules = rules(read('src/styles/tokens.css'));
const block = (selector: string) => {
  const found = tokenRules.find((r) => r.selector === selector);
  if (!found) throw new Error(`tokens.css has no ${selector} block`);
  return found.decls;
};
const LIGHT = block(':root');
const DARK = block(':root[data-theme="dark"]');
const DARK_BY_PREFERENCE = block(':root:not([data-theme="light"])');
const THEMES = { light: LIGHT, dark: new Map([...LIGHT, ...DARK]) };

function resolve(value: string, theme: Map<string, string>): string {
  const v = value.match(/^var\((--[\w-]+)\)$/);
  if (!v) return value;
  const next = theme.get(v[1]);
  if (!next) throw new Error(`${v[1]} is not defined`);
  return resolve(next, theme);
}

function parse(color: string): RGBA {
  const h = color.match(/^#([0-9a-f]{6})$/i);
  if (h) return [0, 2, 4].map((i) => parseInt(h[1].slice(i, i + 2), 16)).concat(1) as RGBA;
  if (color === '#fff') return [255, 255, 255, 1];
  const f = color.match(/^rgba?\(([^)]+)\)$/);
  if (f) {
    const [r, g, b, a = 1] = f[1].split(',').map(Number);
    return [r, g, b, a];
  }
  throw new Error(`cannot read colour ${color}`);
}

const over = (top: RGBA, under: RGBA): RGBA => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3])).concat(1) as RGBA;
const channel = (c: number) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const luminance = ([r, g, b]: RGBA) => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
function ratio(a: RGBA, b: RGBA) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const AA = 4.5;
const global = rules(read('src/styles/global.css'));
const background = (r: Rule) => r.decls.get('background') ?? r.decls.get('background-color');

describe('colour contrast of the design tokens', () => {
  it('gives dark mode the same tokens whether it comes from the system or the toggle', () => {
    expect(Object.fromEntries(DARK_BY_PREFERENCE)).toEqual(Object.fromEntries(DARK));
  });

  const filled = global.filter((r) => background(r) === 'var(--signal)' && r.decls.has('color'));

  it('finds the text controls filled with the accent', () => {
    expect(filled.map((r) => r.selector).join(' ')).toMatch(/\.keycap\.on[\s\S]*\.run-btn/);
  });

  for (const [name, theme] of Object.entries(THEMES)) {
    it(`keeps text on accent-filled controls at AA in ${name} mode`, () => {
      const fill = parse(resolve('var(--signal)', theme));
      const failing = filled
        .map((r) => ({ selector: r.selector, color: r.decls.get('color')! }))
        .map((r) => ({ ...r, ratio: ratio(over(parse(resolve(r.color, theme)), fill), fill) }))
        .filter((r) => r.ratio < AA)
        .map((r) => `${r.selector}: ${r.color} at ${r.ratio.toFixed(2)}:1`);
      expect(failing).toEqual([]);
    });

    it(`keeps accent text at AA on every surface it is drawn on in ${name} mode`, () => {
      const text = parse(resolve('var(--signal)', theme));
      const surfaces = ['--panel', '--chassis', '--recess'].map((s) => [s, parse(resolve(`var(${s})`, theme))] as const);
      const soft = parse(resolve('var(--signal-soft)', theme));
      const tinted = surfaces.filter(([s]) => s !== '--recess').map(([s, c]) => [`--signal-soft over ${s}`, over(soft, c)] as const);
      const failing = [...surfaces, ...tinted]
        .map(([s, c]) => [s, ratio(text, c)] as const)
        .filter(([, r]) => r < AA)
        .map(([s, r]) => `${s}: ${r.toFixed(2)}:1`);
      expect(failing).toEqual([]);
    });
  }

  it('keeps the accent tint the accent colour', () => {
    for (const theme of Object.values(THEMES)) {
      expect(parse(resolve('var(--signal-soft)', theme)).slice(0, 3)).toEqual(parse(resolve('var(--signal)', theme)).slice(0, 3));
    }
  });
});
