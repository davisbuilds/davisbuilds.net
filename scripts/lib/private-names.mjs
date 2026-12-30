// WHY: Read the private inventory at deploy time because putting it in this repository would publish it.
import { APPS } from '../../src/data/parts.ts';
import { FILM } from '../../src/data/harnessviz.ts';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

export const EXTRA_NAMES = 'private/names.txt';

const gh = (args) => execFileSync('gh', args, { encoding: 'utf8' }).split('\n').map((s) => s.trim()).filter(Boolean);

export function parseNamesFile(text) {
  const names = [];
  const canaries = [];
  const commonWords = [];
  for (const line of text.split('\n')) {
    const entry = line.replace(/#.*/, '').trim();
    const canary = /^github:\s*(\S+)$/.exec(entry);
    const commonWord = /^common-word:\s*(\S+)$/.exec(entry);
    if (canary) canaries.push(canary[1]);
    else if (commonWord) commonWords.push(commonWord[1]);
    else if (entry) names.push(entry);
  }
  return { names, canaries, commonWords };
}

// WHY: A successful GitHub request can still return a partial inventory if the login lacks access.
export function checkCanaries(listed, canaries) {
  if (!canaries.length) throw new Error(`${EXTRA_NAMES} names no \`github:\` canary, so a partial GitHub list would pass unnoticed`);
  const seen = new Set(listed.map((n) => n.toLowerCase()));
  const missing = canaries.filter((c) => !seen.has(c.toLowerCase()));
  if (missing.length) throw new Error(`the gh login can't see private repositories ${missing.join(', ')}; the private-name scan would be incomplete`);
}

// WHY: Throws unless the token can see every private repository: a classic or
// OAuth token with the `repo` scope. A fine-grained or app token can be
// limited to selected repositories and reports no scopes at all. `response`
// is `gh api -i` output.
export function checkScopes(response) {
  const scopes = /^x-oauth-scopes:(.*)$/im.exec(response)?.[1].split(',').map((s) => s.trim()) ?? [];
  if (!scopes.includes('repo')) throw new Error("the gh login's token lacks the repo scope (a fine-grained or app token may see only some private repositories); log in with `gh auth login`");
}

export function privateNames(self) {
  // WHY: Required: without it the scan would silently skip every project it lists.
  if (!existsSync(EXTRA_NAMES)) throw new Error(`${EXTRA_NAMES} is missing; the private-name scan needs it`);
  const { names: extra, canaries, commonWords } = parseNamesFile(readFileSync(EXTRA_NAMES, 'utf8'));
  const userResponse = execFileSync('gh', ['api', '-i', 'user'], { encoding: 'utf8' });
  checkScopes(userResponse);
  const bodyStart = userResponse.search(/\r?\n\r?\n/);
  const owner = bodyStart >= 0 ? JSON.parse(userResponse.slice(bodyStart).trim()).login?.toLowerCase() : null;
  const listed = gh(['api', '--paginate', 'user/repos?visibility=private&affiliation=owner&per_page=100', '--jq', '.[].name']);
  checkCanaries(listed, canaries);
  const common = [...new Set(commonWords.map((w) => w.toLowerCase()))];
  const ownerSlugs = owner ? common.map((w) => `${owner}/${w}`) : [];
  const names = new Set([...listed, ...extra, ...canaries, ...common, ...ownerSlugs].map((n) => n.toLowerCase()));
  names.delete(self.toLowerCase());
  return { names: [...names], commonWords: common };
}

export function publicNames() {
  return gh(['api', '--paginate', 'user/repos?visibility=public&affiliation=owner&per_page=100', '--jq', '.[].name']).map((n) => n.toLowerCase());
}

// WHY: Token boundaries prevent a short project name from matching an unrelated longer word.
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const words = (name) => name.split(/[-_\s]+/).filter(Boolean);
// WHY: A multi-word name is published as a display name too ("Foo Bar",
// "FooBar"). Only names of 8 or more letters joined get those forms, so a
// short pair of common words ("to-do") can't match ordinary prose.
const LOOSE_MIN = 8;
const isLoose = (name) => words(name).length > 1 && words(name).join('').replace(/[^a-z]/gi, '').length >= LOOSE_MIN;
export const tokenRe = (name) => {
  const body = isLoose(name) ? `(?:${escape(name)}|${words(name).map(escape).join('(?:[-_]|\\s+)?')})` : escape(name);
  return new RegExp(`(?<![a-z0-9_-])${body}(?![a-z0-9_-])`, 'i');
};
const key = (name) => words(name.toLowerCase()).join('');

// WHY: Built files whose text is the site's own. Demo files and the harnessviz
// film's files are copied verbatim from public repositories (oneshots, each
// game's, harnessviz), whose changes the pin bump review reads; an ordinary word
// or variable name there that happens to match a project name is code or data,
// not a mention. Their paths are still scanned.
const isDemoFile = (file) => /^(oneshots|games)\/[^/]+\/files\//.test(file);
const isFilmFile = (file) => file.startsWith(`${FILM.folder}/`) && /^(index\.html|data\.js|film\/.+)$/.test(file.slice(FILM.folder.length + 1));
export const scannable = (file) => /\.(html|xml|txt|json|js|css|md|svg)$/.test(file) && !isDemoFile(file) && !isFilmFile(file);

const BUILT_PATHS = 'built paths';

// WHY: File paths also reach the public deployment and can disclose names independently of file contents.
export const scanTargets = (built, read) => [
  ...built.filter(scannable).map((f) => [f, read(f)]),
  [BUILT_PATHS, built.join('\n')],
];

export const contentControl = (texts, names) => findNames(texts.filter(([file]) => file !== BUILT_PATHS), names);

export function findNames(texts, names) {
  const hits = [];
  for (const name of names) {
    const re = tokenRe(name);
    for (const [file, text] of texts) if (re.test(text)) hits.push(`${file}: ${name}`);
  }
  return hits;
}

const destinationsIn = (text) => [
  // WHY: HTML tag boundaries keep a standalone approved name from being interpreted as a path.
  ...(text.match(/(?:[a-z0-9._~@%:+-]*[\/\\])+[a-z0-9._~@%:+/\\-]+/gi) ?? []),
  ...(text.match(/(?:[a-z0-9_~@%+-]+\.)+[a-z0-9_~@%+-]+/gi) ?? []),
  ...(text.match(/(?:https?:\/\/|\/\/|\b(?:[a-z0-9-]+\.)+[a-z]{2,}[/:])[^\s<>"'`\)\]]+/gi) ?? []),
  ...Array.from(text.matchAll(/\b(?:href|src|action)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi), (m) => m[1] ?? m[2] ?? m[3]),
  ...Array.from(text.matchAll(/\]\(([^)\s]+)/g), (m) => m[1]),
  // WHY: Complete quoted and url() values, so a destination with a space in it is read whole.
  // No < or >: a quote closing one attribute and one opening the next enclose markup, not a value.
  ...Array.from(text.matchAll(/(["'`])((?:(?!\1)[^\n<>])*[\/\\](?:(?!\1)[^\n<>])*)\1/g), (m) => m[2]),
  ...Array.from(text.matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi), (m) => m[2]),
].join('\n');

// WHY: Like destinationsIn, but skips bare two-word prose slash pairs (such as
// "desk/glass") while keeping URLs, attributes, quoted/rooted/multi-segment/Windows
// paths and dotted names guarded for common-word exemptions.
const commonWordDestinationsIn = (text) => [
  ...(text.match(/(?<![a-z0-9._~@%:+-])(?:~|\.\.?)?(?:\/[a-z0-9._~@%:+-]+)+/gi) ?? []),
  ...(text.match(/(?:[a-z0-9._~@%:+-]*\\)+[a-z0-9._~@%:+\\-]+/gi) ?? []),
  ...(text.match(/[a-z0-9._~@%:+-]+(?:\/[a-z0-9._~@%:+-]+){2,}/gi) ?? []),
  ...(text.match(/(?:[a-z0-9_~@%+-]+\.)+[a-z0-9_~@%+-]+/gi) ?? []),
  ...(text.match(/(?:https?:\/\/|\/\/|\b(?:[a-z0-9-]+\.)+[a-z]{2,}[/:])[^\s<>"'`\)\]]+/gi) ?? []),
  ...Array.from(text.matchAll(/\b(?:href|src|action)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi), (m) => m[1] ?? m[2] ?? m[3]),
  ...Array.from(text.matchAll(/\]\(([^)\s]+)/g), (m) => m[1]),
  ...Array.from(text.matchAll(/(["'`])((?:(?!\1)[^\n<>])*[\/\\](?:(?!\1)[^\n<>])*)\1/g), (m) => m[2]),
  ...Array.from(text.matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi), (m) => m[2]),
].join('\n');

// WHY: Application brands may be deliberately published without publishing source.
// Scope and canary validation still happen in privateNames before this scan.
export function findPrivateNames(texts, names, apps = APPS, commonWords = []) {
  const named = new Map(apps.filter((app) => app.publishedName === true).map((app) => [key(app.name), app.name]));
  const approved = new Map(apps.filter((app) => app.publishedBrand === true && app.url).map((app) => [app.name.toLowerCase(), app.url]));
  const common = new Set(commonWords.map((w) => w.toLowerCase()));
  const ordinary = names.filter((name) => !approved.has(name.toLowerCase()) && !named.has(key(name)) && !common.has(name.toLowerCase()));
  const hits = findNames(texts, ordinary);
  for (const name of names.filter((name) => !approved.has(name.toLowerCase()) && named.has(key(name)))) {
    // WHY: Only the approved display text itself is exempt; the slug or any other
    // form of the name in the same text is still a mention.
    const display = named.get(key(name));
    const guarded = texts.map(([file, content]) => {
      if (file === BUILT_PATHS) return [file, content];
      const destinations = destinationsIn(content.replace(/\\\//g, '/'));
      return [file, [content.replaceAll(display, ' '), destinations].join('\n')];
    });
    hits.push(...findNames(guarded, [name]));
  }
  for (const name of names.filter((name) => !approved.has(name.toLowerCase()) && !named.has(key(name)) && common.has(name.toLowerCase()))) {
    // WHY: An ordinary English word that happens to be a private repo name is allowed
    // in prose, while URLs, links, paths and built filenames remain guarded.
    const guarded = texts.map(([file, content]) => [
      file,
      file === BUILT_PATHS ? content : commonWordDestinationsIn(content.replace(/\\\//g, '/')),
    ]);
    hits.push(...findNames(guarded, [name]));
  }
  for (const name of names.filter((name) => approved.has(name.toLowerCase()))) {
    // WHY: An approved display name is not permission to expose a source URL,
    // another host, or a build path. Only the curated live destination is OK.
    const protectedTexts = texts.map(([file, content]) => {
      const liveUrl = approved.get(name.toLowerCase());
      // WHY: Remove only a complete curated URL, before collecting path tokens.
      // Prefix/suffix matches must not hide a different destination.
      const normalized = content.replace(/\\\//g, '/').replaceAll(liveUrl, (url, offset, full) => {
        const boundary = (c) => c === undefined || /[\s<>"'`()[\]]/.test(c);
        return boundary(full[offset - 1]) && boundary(full[offset + url.length]) ? '' : url;
      });
      return [file, file === BUILT_PATHS ? content : destinationsIn(normalized)];
    });
    hits.push(...findNames(protectedTexts, [name]));
  }
  return hits;
}
