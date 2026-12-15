// WHY: Fail rather than strip: the essay's Markdown copy serves the raw body, which never passes through this pipeline.
import { readFileSync } from 'node:fs';
import { parseFragment } from 'parse5';

function walk(node, fn) {
  fn(node);
  for (const child of node.children ?? []) walk(child, fn);
}

// WHY: Scripting off, as the site's rehype-raw parses, so a comment inside <noscript> is still a comment.
export function htmlCommentLines(html) {
  const lines = [];
  const visit = (node) => {
    if (node.nodeName === '#comment') lines.push(node.sourceCodeLocation.startLine - 1);
    for (const child of node.childNodes ?? []) visit(child);
    if (node.content) visit(node.content);
  };
  visit(parseFragment(html, { sourceCodeLocationInfo: true, scriptingEnabled: false }));
  return lines;
}

function frontmatterLines(file) {
  const body = String(file.value ?? '');
  if (!file.path) return 0;
  try {
    const raw = readFileSync(file.path, 'utf8');
    const at = raw.lastIndexOf(body);
    return at < 0 ? 0 : (raw.slice(0, at).match(/\n/g)?.length ?? 0);
  } catch {
    return 0;
  }
}

export default function remarkNoHtmlComments() {
  return (tree, file) => {
    const lines = [];
    walk(tree, (node) => {
      if (node.type !== 'html') return;
      for (const offset of htmlCommentLines(node.value)) lines.push((node.position?.start.line ?? 1) + offset);
    });
    if (!lines.length) return;
    const offset = frontmatterLines(file);
    const where = lines.map((l) => `line ${l + offset}`).join(', ');
    throw new Error(`${file.path ?? 'essay'}: HTML comment at ${where} would be published in the page source and the essay's Markdown copy; delete it in the note and re-import`);
  };
}
