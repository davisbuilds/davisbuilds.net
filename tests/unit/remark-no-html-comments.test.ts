import { fromMarkdown } from 'mdast-util-from-markdown';
import { describe, expect, it } from 'vitest';
import remarkNoHtmlComments from '../../src/lib/remark-no-html-comments.mjs';

const check = (body: string) => () => (remarkNoHtmlComments() as (tree: unknown, file: { value: string }) => void)(fromMarkdown(body), { value: body });

describe('remarkNoHtmlComments', () => {
  it('fails on an HTML comment anywhere in the body, naming each line', () => {
    expect(check('Intro.\n\n<!-- a private aside -->\n')).toThrow(/HTML comment at line 3\b/);
    expect(check('Text <!-- inline --> more.\n')).toThrow(/line 1\b/);
    expect(check('One.\n\n<div>\n<!-- nested -->\n</div>\n\nTwo <!-- b -->\n')).toThrow(/line 4, line 7\b/);
  });

  it('allows comment delimiters inside an attribute value, which are not a comment', () => {
    expect(check('Say <abbr title="opens with <!--">HTML</abbr>.\n\n<p title="<!-- x -->">Kept.</p>\n')).not.toThrow();
    expect(check('<p title="x"><!-- real --></p>\n')).toThrow(/line 1\b/);
  });

  it('finds a comment inside noscript, which the page parses with scripting off', () => {
    expect(check('<noscript>\n<!-- fallback aside -->\n</noscript>\n')).toThrow(/line 2\b/);
  });

  it('allows a comment shown as code, and other raw HTML', () => {
    expect(check('Show `<!-- x -->` or \\<!-- escaped -->.\n\n```html\n<!-- fenced -->\n```\n\n<abbr title="x">X</abbr>\n')).not.toThrow();
  });
});
