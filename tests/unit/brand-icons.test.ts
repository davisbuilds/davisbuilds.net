import { describe, expect, it } from 'vitest';
import { brandIconId } from '../../src/lib/brand-icons';

describe('brandIconId', () => {
  it.each([
    ['GitHub', 'brand-github'],
    ['Codex', 'brand-codex'],
    ['Codex (cloud session)', 'brand-codex'],
    ['Claude Code', 'brand-claude-code'],
    ['Claude Code (cloud session)', 'brand-claude-code'],
    ['Antigravity', 'brand-antigravity'],
    ['Gemini CLI', 'brand-gemini'],
    ['Cursor', 'brand-cursor'],
    ['OpenCode', 'brand-opencode'],
    ['Pi', 'brand-pi'],
    ['Devin', 'brand-devin'],
    ['ChatGPT Work (cloud session)', 'brand-openai'],
    ['GPT-6 Astra', 'brand-openai'],
    ['GPT 6.2 Astra', 'brand-openai'],
    ['GPT-5.6 Sol', 'brand-openai'],
    ['Claude Opus 5.5', 'brand-anthropic'],
    ['Claude Fable 5.2', 'brand-anthropic'],
    ['Fable 5', 'brand-anthropic'],
    ['Gemini 3 Pro', 'brand-gemini'],
    ['Python', 'brand-python'],
    ['TypeScript', 'brand-typescript'],
    ['Go', 'brand-go'],
  ])('gives %s the mark %s', (label, id) => {
    expect(brandIconId(label)).toBe(id);
  });

  it.each(['OpenCoder', 'Pie', 'Pi agent', 'Devine', 'Other', 'unrecorded', 'fixture harness', 'Other Model', 'Claudette', 'GPTs', 'Golang', 'Gopher', ''])('gives %j no mark', (label) => {
    expect(brandIconId(label)).toBeNull();
  });
});
