// WHY: Fail rather than strip: the essay's Markdown copy serves the raw body, which never passes through this pipeline.
import { readFileSync } from 'node:fs';

function walk(node, fn) {
  fn(node);
  for (const child of node.children ?? []) walk(child, fn);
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
      if (node.type !== 'html' || !node.value.includes('<!--')) return;
      const before = node.value.slice(0, node.value.indexOf('<!--'));
      lines.push((node.position?.start.line ?? 1) + (before.match(/\n/g)?.length ?? 0));
    });
    if (!lines.length) return;
    const offset = frontmatterLines(file);
    const where = lines.map((l) => `line ${l + offset}`).join(', ');
    throw new Error(`${file.path ?? 'essay'}: HTML comment at ${where} would be published in the page source and the essay's Markdown copy; delete it in the note and re-import`);
  };
}
