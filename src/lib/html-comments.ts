import { parseFragment } from 'parse5';

type Parse5Node = { nodeName: string; data?: string; childNodes?: Parse5Node[]; content?: Parse5Node };

function comments(fragment: Parse5Node): Parse5Node[] {
  const found: Parse5Node[] = [];
  const visit = (node: Parse5Node) => {
    if (node.nodeName === '#comment') found.push(node);
    for (const child of node.childNodes ?? []) visit(child);
    if (node.content) visit(node.content);
  };
  visit(fragment);
  return found;
}

// WHY: Scripting off, as the site's rehype-raw parses, so <noscript> content is markup.
const parse = (html: string, locations = false) =>
  parseFragment(html, { scriptingEnabled: false, sourceCodeLocationInfo: locations }) as unknown as Parse5Node;

// WHY: One raw HTML node read on its own: an unclosed comment empties the rest of
// the page but still ships in the Markdown copy, so the rendered page can't show it.
export function nodeCommentLines(html: string): number[] {
  return comments(parse(html, true)).map((c) => (c as Parse5Node & { sourceCodeLocation: { startLine: number } }).sourceCodeLocation.startLine - 1);
}

// WHY: Read the essay's rendered HTML, the page the site actually serves, so the
// surrounding markup decides what is a comment (a <title> inside an inline <svg>).
function renderedComments(html: string): string[] {
  return comments(parse(html)).map((c) => c.data ?? '');
}

export function commentLines(html: string, source: string, firstLine = 1): { line: number | null; text: string }[] {
  let from = 0;
  return renderedComments(html).map((data) => {
    const text = `<!--${data}`;
    const at = source.indexOf(text, from);
    if (at < 0) return { line: null, text };
    from = at + text.length;
    return { line: firstLine + (source.slice(0, at).match(/\n/g)?.length ?? 0), text };
  });
}
