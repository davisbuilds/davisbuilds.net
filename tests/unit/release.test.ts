import { describe, expect, it } from 'vitest';
import { checkServedFiles, sha256, urlFor } from '../../scripts/lib/release.mjs';

describe('urlFor (served-file verification)', () => {
  it('maps directory indexes to their directory', () => {
    expect(urlFor('index.html')).toBe('https://davisbuilds.net/');
    expect(urlFor('systems/index.html')).toBe('https://davisbuilds.net/systems/');
    expect(urlFor('404.html')).toBe('https://davisbuilds.net/404.html');
  });

  it('encodes each path segment, so a name with URL delimiters is fetched as itself', () => {
    expect(urlFor('oneshots/run/files/asset#x.png')).toBe('https://davisbuilds.net/oneshots/run/files/asset%23x.png');
    expect(urlFor('oneshots/run/files/a b?c%.js')).toBe('https://davisbuilds.net/oneshots/run/files/a%20b%3Fc%25.js');
    expect(urlFor('a#b/index.html')).toBe('https://davisbuilds.net/a%23b/');
  });
});

describe('checkServedFiles (public verification)', () => {
  const page = (body: string) => [body, sha256(Buffer.from(body))] as const;
  const files = {
    'index.html': page('<p>home</p>'),
    'oneshots/run/files/index.html': page('<p>run</p>'),
    'games/game/files/index.html': page('<p>game</p>'),
  };
  const entries = Object.entries(files).map(([file, [, hash]]) => [file, hash]);
  const SANDBOX = "sandbox allow-scripts; default-src 'none'";
  const stub = (headers: Record<string, string>) => async (url: string) => {
    const file = Object.keys(files).find((f) => urlFor(f) === url)!;
    const csp = file.includes('/files/') ? headers[file] : undefined;
    return new Response(files[file as keyof typeof files][0], { headers: csp === undefined ? {} : { 'content-security-policy': csp } });
  };
  const run = (headers: Record<string, string>) => checkServedFiles(entries, { fetch: stub(headers) as typeof fetch, log: () => {} });

  it('control: passes when every file matches and every demo path is served sandboxed', async () => {
    expect(await run({ 'oneshots/run/files/index.html': SANDBOX, 'games/game/files/index.html': SANDBOX })).toEqual([]);
  });

  it('fails a demo path served without the sandbox policy header', async () => {
    expect(await run({ 'oneshots/run/files/index.html': SANDBOX })).toEqual([`${urlFor('games/game/files/index.html')}: no sandbox in its Content-Security-Policy header`]);
    expect(await run({ 'oneshots/run/files/index.html': "default-src 'none'", 'games/game/files/index.html': SANDBOX })).toHaveLength(1);
  });

  it('reads the first sandbox in a policy, as browsers do, and needs scripts allowed', async () => {
    const ignored = 'sandbox allow-scripts allow-same-origin; sandbox allow-scripts';
    expect(await run({ 'oneshots/run/files/index.html': SANDBOX, 'games/game/files/index.html': ignored })).toHaveLength(1);
    expect(await run({ 'oneshots/run/files/index.html': SANDBOX, 'games/game/files/index.html': 'sandbox' })).toEqual([`${urlFor('games/game/files/index.html')}: its sandbox blocks scripts, so the demo can't run`]);
    const two = 'sandbox allow-scripts allow-same-origin, sandbox allow-scripts allow-forms';
    expect(await run({ 'oneshots/run/files/index.html': SANDBOX, 'games/game/files/index.html': two })).toEqual([]);
  });

  it('checks a demo page whatever the case of its extension', async () => {
    const upper = { 'games/game/files/Demo.HTML': page('<p>upper</p>') };
    const entries = Object.entries(upper).map(([file, [, hash]]) => [file, hash]);
    const fetchStub = async () => new Response(upper['games/game/files/Demo.HTML'][0]);
    expect(await checkServedFiles(entries, { fetch: fetchStub as unknown as typeof fetch, log: () => {} })).toEqual([`${urlFor('games/game/files/Demo.HTML')}: no sandbox in its Content-Security-Policy header`]);
  });

  it('reports a file it cannot fetch as unreachable, and still checks the rest', async () => {
    const down = urlFor('oneshots/run/files/index.html');
    const flaky = (async (url: string) => {
      if (url === down) throw new TypeError('fetch failed', { cause: Object.assign(new Error('Connect Timeout Error'), { code: 'UND_ERR_CONNECT_TIMEOUT' }) });
      if (url === urlFor('index.html')) return new Response('<p>changed</p>');
      return stub({ 'games/game/files/index.html': SANDBOX })(url);
    }) as typeof fetch;
    const logged: string[] = [];
    const problems = await checkServedFiles(entries, { fetch: flaky, log: (line: string) => logged.push(line) });
    expect(problems.toSorted()).toEqual([
      `${urlFor('index.html')}: 200, content differs`,
      `${down}: not fetched (UND_ERR_CONNECT_TIMEOUT); rerun node scripts/verify-deploy.mjs --public once the site answers`,
    ].toSorted());
    expect(logged).toEqual(['served files: 1 of 3 match']);
  });

  it('names a refused fetch by its cause when the cause has no code', async () => {
    const refused = (async () => { throw new TypeError('fetch failed', { cause: new Error('bad port') }); }) as typeof fetch;
    const problems = await checkServedFiles(entries.slice(0, 1), { fetch: refused, log: () => {} });
    expect(problems).toEqual([`${urlFor('index.html')}: not fetched (bad port); rerun node scripts/verify-deploy.mjs --public once the site answers`]);
  });

  it('reports a body that stops arriving as unreachable too', async () => {
    const stalled = (async () => ({ ok: true, status: 200, headers: new Headers(), arrayBuffer: async () => { throw new DOMException('The operation was aborted due to timeout', 'TimeoutError'); } })) as unknown as typeof fetch;
    const problems = await checkServedFiles(entries.slice(0, 1), { fetch: stalled, log: () => {} });
    expect(problems).toEqual([`${urlFor('index.html')}: not fetched (TimeoutError); rerun node scripts/verify-deploy.mjs --public once the site answers`]);
  });

  it('fails a sandbox that allows more than scripts', async () => {
    const loose = 'sandbox allow-scripts allow-same-origin';
    expect(await run({ 'oneshots/run/files/index.html': SANDBOX, 'games/game/files/index.html': loose })).toEqual([`${urlFor('games/game/files/index.html')}: its sandbox allows allow-scripts allow-same-origin, not only scripts`]);
  });
});
