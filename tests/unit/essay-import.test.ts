import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { convertNote, slugFromFileName, sourceHash, sourceOf } from '../../src/lib/essay-import';
import { checkRawDates, essaySchema } from '../../src/lib/essay-schema';

const BODY = 'An opening paragraph.\n\n## What worked\n\n1. **A point.** With a [link](https://example.com/).\n';

const note = (patch: Record<string, string> = {}, body = BODY) => {
  const fields: Record<string, string> = {
    title: 'Working with Agents',
    description: 'Lessons from building with agents over the past year',
    type: 'article',
    status: 'finished',
    confidence: 'likely',
    importance: '8',
    created: '2026-08-16',
    updated: '2026-10-09',
    written_by: 'Davis',
    published: '2026-10-10',
    tags: '\n  - agents\n  - writing',
    ...patch,
  };
  const lines = Object.entries(fields).filter(([, v]) => v !== '<omit>').map(([k, v]) => (v.startsWith('\n') || v === '' ? `${k}:${v}` : `${k}: ${v}`));
  return `---\n${lines.join('\n')}\n---\n${body}`;
};

const problems = (text: string, file = 'Working with Agents.md'): string => {
  try {
    convertNote(text, file);
  } catch (e) {
    return (e as Error).message;
  }
  throw new Error('expected convertNote to refuse the note');
};

const frontmatterOf = (markdown: string) => markdown.match(/^---\n([\s\S]*?)\n---\n/)![1];

describe('slugFromFileName', () => {
  it('makes the URL slug from the note name', () => {
    expect(slugFromFileName('Working with Agents.md')).toBe('working-with-agents');
    expect(slugFromFileName('25y - what I’d say to 18y me.md')).toBe('25y-what-id-say-to-18y-me');
    expect(slugFromFileName('On-prem is so back.md')).toBe('on-prem-is-so-back');
    expect(slugFromFileName('The Self-Governing System That Couldn\'t See Itself.md')).toBe('the-self-governing-system-that-couldnt-see-itself');
  });
});

describe('convertNote', () => {
  it('drops vault-only keys and the writing tag, keeps the body byte for byte', () => {
    const { slug, markdown } = convertNote(note(), 'Working with Agents.md');
    expect(slug).toBe('working-with-agents');
    const fm = frontmatterOf(markdown);
    expect(fm).not.toMatch(/^type:/m);
    expect(fm).toMatch(/^tags: \["agents"\]$/m);
    expect(markdown.endsWith(`---\n${BODY}`)).toBe(true);
  });

  it('writes frontmatter the site build accepts, with the same values', () => {
    const fm = frontmatterOf(convertNote(note({ also_on: 'https://davisbuilds.substack.com/p/working-with-agents' }), 'x.md').markdown);
    expect(checkRawDates(fm)).toEqual([]);
    const data = essaySchema.parse(parse(fm, { schema: 'core' }));
    expect(data).toMatchObject({ title: 'Working with Agents', importance: 8, confidence: 'likely', written_by: 'Davis', tags: ['agents'], also_on: 'https://davisbuilds.substack.com/p/working-with-agents' });
    expect(data.published?.toISOString().slice(0, 10)).toBe('2026-10-10');
  });

  it('quotes text that YAML would otherwise misread', () => {
    const fm = frontmatterOf(convertNote(note({ title: '"Yes: no # maybe"' }), 'x.md').markdown);
    expect(fm).toMatch(/^title: "Yes: no # maybe"$/m);
  });

  it('keeps checking values when a field is blank, so one run lists everything', () => {
    const msg = problems(note({ title: '', confidence: 'very likely', updated: '2026-02-30' }));
    expect(msg).toContain('`title` is blank');
    expect(msg).toContain('confidence');
    expect(msg).toContain('updated');
    expect(msg.match(/title/g)).toHaveLength(1);
  });

  it('lists every blank field the site needs, not just the first', () => {
    const msg = problems(note({ confidence: '', updated: '', published: '' }));
    expect(msg).toContain('`confidence` is blank');
    expect(msg).toContain('`updated` is blank');
    expect(msg).toContain('`published` is blank');
  });

  it('imports a note without written_by, and leaves a blank one out', () => {
    for (const written_by of ['<omit>', '']) {
      const fm = frontmatterOf(convertNote(note({ written_by }), 'x.md').markdown);
      expect(fm).not.toMatch(/^written_by:/m);
      expect(essaySchema.safeParse(parse(fm, { schema: 'core' })).success).toBe(true);
    }
  });

  it('refuses a note tagged ai-generated', () => {
    expect(problems(note({ tags: '\n  - agents\n  - ai-generated\n  - writing' }))).toContain('ai-generated');
  });

  it('compares tags trimmed and in any case, as Obsidian does', () => {
    expect(problems(note({ tags: '\n  - agents\n  - " ai-generated "' }))).toContain('ai-generated');
    expect(problems(note({ tags: '\n  - agents\n  - AI-Generated' }))).toContain('ai-generated');
    const fm = frontmatterOf(convertNote(note({ tags: '\n  - " agents "\n  - Writing' }), 'x.md').markdown);
    expect(fm).toMatch(/^tags: \["agents"\]$/m);
  });

  it('records which note it came from, in a comment the build ignores, without its folders', () => {
    const { markdown } = convertNote(note(), 'Working with Agents.md');
    expect(sourceOf(markdown)).toEqual({ note: 'Working with Agents.md', hash: sourceHash('Working with Agents.md') });
    const nested = convertNote(note(), 'Working with Agents.md', 'Client Work/Writing/Working with Agents.md').markdown;
    expect(nested.split('\n')[1]).not.toContain('Client Work');
    expect(sourceOf(nested)).toEqual({ note: 'Working with Agents.md', hash: sourceHash('Client Work/Writing/Working with Agents.md') });
    expect(sourceHash('Client Work/Writing/Working with Agents.md')).not.toBe(sourceHash('Other/Working with Agents.md'));
    expect(sourceOf('---\ntitle: "Hand-written"\n---\nBody\n')).toBeNull();
  });

  it('still reads the folder path that earlier imports recorded', () => {
    const old = '---\n# imported from vault note "Projects/Writing/Working With Agents.md"; edit it there and re-run scripts/import-essay.mjs\ntitle: "x"\n---\n';
    expect(sourceOf(old)).toEqual({ note: 'Working With Agents.md', hash: sourceHash('Projects/Writing/Working With Agents.md') });
  });

  it('refuses tags that are not a list of text, so ai-generated cannot slip through', () => {
    expect(problems(note({ tags: 'ai-generated' }))).toContain('`tags` must be a list');
    expect(problems(note({ tags: '\n  - agents\n  - 7' }))).toContain('`tags` must be a list');
    expect(problems(note({ tags: '\n  - agents\n  - [ai-generated]' }))).toContain('`tags` must be a list');
  });

  it('refuses values the site rejects, with a hint for importance saved as text', () => {
    expect(problems(note({ confidence: 'very likely' }))).toContain('confidence');
    expect(problems(note({ importance: '"8"' }))).toContain('Number');
    expect(problems(note({ published: '2026-08-01' }))).toContain('`published` is earlier than `created`');
  });

  it('refuses a published date in the future, stating the rule', () => {
    const msg = problems(note({ published: '2999-01-01' }));
    expect(msg).toContain('`published`');
    expect(msg).toContain('one day after today (UTC)');
  });

  it('refuses a note whose name makes an empty slug, instead of writing a file the build skips', () => {
    for (const file of ['日本語.md', '🚀.md', '-- .md']) {
      const msg = problems(note(), file);
      expect(msg, file).toContain('no ASCII letters or digits');
      expect(msg, file).toContain('rename');
    }
  });

  it('refuses a misspelled key and a note that is not an article', () => {
    expect(problems(note({ confidance: 'likely' }))).toContain('`confidance`');
    expect(problems(note({ type: 'edit-notes' }))).toContain('type: article');
    expect(problems('No frontmatter here.\n')).toContain('frontmatter');
  });

  it('refuses Obsidian-only syntax, naming its line in the note', () => {
    const line3 = note({}, '').split('\n').length + 2;
    for (const [line, kind] of [
      ['See [[Other Note]].', 'wikilink'],
      ['![[diagram.png]]', 'wikilink'],
      ['This is ==highlighted== text.', 'highlight'],
      ['%% a private comment %%', 'comment'],
      ['> [!note] A callout', 'callout'],
      ['Text with an inline^[note inside it] footnote.', 'inline footnote'],
      ['A paragraph with a block identifier ^abc123', 'block identifier'],
      ['^para-id', 'block identifier'],
      ['- A list item ^item-2', 'block identifier'],
    ]) {
      const msg = problems(note({}, `First line.\n\n${line}\n`));
      expect(msg, line).toContain(kind);
      expect(msg, line).toContain(`line ${line3}:`);
    }
  });

  it('refuses an HTML comment, which Obsidian hides but the page source and Markdown copy would publish', () => {
    const line3 = note({}, '').split('\n').length + 2;
    for (const line of ['<!-- ask the client first -->', 'Text <!-- an aside --> more.', '<div>', '<!--']) {
      const body = line === '<div>' ? `First line.\n\n<div>\n<!-- inside -->\n</div>\n` : `First line.\n\n${line}\n`;
      const msg = problems(note({}, body));
      expect(msg, line).toContain('HTML comment');
      expect(msg, line).toContain(`line ${line === '<div>' ? line3 + 1 : line3}:`);
    }
  });

  it('refuses a relative link to another note, which would be dead on the site', () => {
    const line3 = note({}, '').split('\n').length + 2;
    for (const line of ['See [the other note](Other%20Note.md).', 'See [a heading](<Folder/Other Note.md#Heading>).', 'See [a note][ref].\n\n[ref]: ./Other.MD']) {
      const msg = problems(note({}, `First line.\n\n${line}\n`));
      expect(msg, line).toContain('link to another note');
      expect(msg, line).toContain(line.includes('[ref]:') ? `line ${line3 + 2}:` : `line ${line3}:`);
    }
  });

  it('keeps ordinary footnotes, carets, and links to the web or the site', () => {
    const body = [
      'A claim[^1] and another[^note].',
      '',
      '2^10 is 1024, x^2 grows, and the ^ operator is XOR; see `a ^b` and \\^[escaped].',
      '',
      'Links: [web](https://example.com/notes.md), [site](/writing/other/), [here](#heading), [call](tel:+15550100).',
      '',
      '```text',
      'A fenced line ^block-id and inline^[note]',
      '```',
      '',
      '[^1]: The first footnote.',
      '[^note]: Notes.md',
      '',
    ].join('\n');
    expect(convertNote(note({}, body), 'x.md').markdown.endsWith(body)).toBe(true);
  });

  it('allows that syntax inside code, where it is shown rather than used', () => {
    const body = 'Use `[[wikilinks]]` and `==marks==` sparingly, or escape them: \\[\\[Example\\]\\], \\[[Half]], \\%\\%, \\%%, \\=\\=x\\=\\=.\n\n> \\[!note] shown, not a callout\n\n```md\n[[Note]] %% hidden %%\n> [!tip] x\n```\n\n    [[Indented]] ==code== %%\n\n~~~\n[[Tilde]]\n~~~\n\nShow `<!-- a comment -->` or \\<!-- escaped -->.\n\n```html\n<!-- in a fence -->\n```\n';
    expect(convertNote(note({}, body), 'x.md').markdown.endsWith(body)).toBe(true);
  });
});
