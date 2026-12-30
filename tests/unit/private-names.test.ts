import { describe, expect, it } from 'vitest';
import { checkCanaries, checkScopes, contentControl, findNames, findPrivateNames, parseNamesFile, scannable, scanTargets } from '../../scripts/lib/private-names.mjs';

describe('findNames', () => {
  const texts: [string, string][] = [
    ['index.html', '<a href="https://github.com/someone/secret-tool">Secret-Tool</a> and devtools'],
    ['about.html', 'The Widget AI app, with its own devtools.'],
  ];

  it('finds a name standing as its own token, in any case', () => {
    expect(findNames(texts, ['secret-tool'])).toEqual(['index.html: secret-tool']);
  });

  it('ignores a name inside a longer word', () => {
    expect(findNames(texts, ['tool', 'tools'])).toEqual([]);
  });

  it('finds a name at the end of a sentence or after a dot', () => {
    expect(findNames([['x.md', 'Built with widget.']], ['widget'])).toEqual(['x.md: widget']);
    expect(findNames([['x.css', '.secret-tool{color:red}']], ['secret-tool'])).toEqual(['x.css: secret-tool']);
  });
});

describe('display forms of a multi-word name', () => {
  const forms = ['Widget Forge', 'WidgetForge', 'widget_forge', 'WIDGET-FORGE', 'widget\nforge'];

  it('finds a name of two or more words, 8 or more letters joined, written with any separator or none, in any case', () => {
    for (const form of forms) expect(findNames([['x.html', `<h3>${form}</h3>`]], ['widget-forge'])).toEqual(['x.html: widget-forge']);
    expect(findNames([['about.html', 'The Widget AI app.']], ['widget-ai'])).toEqual(['about.html: widget-ai']);
    expect(findNames([['x.md', 'see a_team_player']], ['a-team-player'])).toEqual(['x.md: a-team-player']);
  });

  it('still needs whole words, so a longer word or a different split does not match', () => {
    expect(findNames([['x.html', 'Widget Forger, widgets forge, my-widget-forge-kit']], ['widget-forge'])).toEqual([]);
  });

  it('finds a display name whose words are separated by a run of whitespace', () => {
    expect(findNames([['x.html', '<h3>Widget  Forge</h3>'], ['y.html', 'Widget\n    Forge']], ['widget-forge'])).toEqual(['x.html: widget-forge', 'y.html: widget-forge']);
  });

  it('counts only letters toward the length that enables display forms', () => {
    expect(findNames([['x.md', 'the release 2026 updates']], ['release-2026'])).toEqual([]);
    expect(findNames([['x.md', 'see release-2026']], ['release-2026'])).toEqual(['x.md: release-2026']);
  });

  it('still finds the name exactly as written, whatever its separators', () => {
    expect(findNames([['x.md', 'see widget--forge'], ['y.md', 'widget-_-forge']], ['widget--forge', 'widget-_-forge'])).toEqual(['x.md: widget--forge', 'y.md: widget-_-forge']);
  });

  it('matches a short multi-word name, or a single word, only as written', () => {
    expect(findNames([['x.md', 'Go Kit and gokit, to do, todo']], ['go-kit', 'to-do'])).toEqual([]);
    expect(findNames([['x.md', 'built with go-kit']], ['go-kit'])).toEqual(['x.md: go-kit']);
    expect(findNames([['x.md', 'Note Book and note_book']], ['notebook'])).toEqual([]);
  });
});

describe('scannable', () => {
  it('reads the site text but not demo files copied from the oneshots and game repositories', () => {
    expect(scannable('index.html')).toBe(true);
    expect(scannable('oneshots/some-run/index.html')).toBe(true);
    expect(scannable('oneshots/some-run/files/src/app.js')).toBe(false);
    expect(scannable('games/some-game/index.html')).toBe(true);
    expect(scannable('games/some-game/play/index.html')).toBe(true);
    expect(scannable('games/some-game/files/index.html')).toBe(false);
    expect(scannable('images/plate.png')).toBe(false);
  });

  it('does not read the harnessviz film, copied from its public repository, but reads anything else under its folder', () => {
    expect(scannable('harnessviz/index.html')).toBe(false);
    expect(scannable('harnessviz/data.js')).toBe(false);
    expect(scannable('harnessviz/film/player.js')).toBe(false);
    expect(scannable('harnessviz/film/fonts/README.md')).toBe(false);
    expect(scannable('harnessviz/notes.txt')).toBe(true);
    expect(scannable('harnessviz/other/index.html')).toBe(true);
    expect(scannable('guides/harnessviz/index.html')).toBe(true);
    expect(scannable('guides/index.html')).toBe(true);
  });
});

describe('scanTargets', () => {
  it('scans built paths as well as text, so a private name in a file name is caught', () => {
    const built = ['index.html', 'images/secret-tool.png', 'oneshots/run/files/other-tool.js', 'games/game/files/third-tool.js', 'harnessviz/film/fourth-tool.js'];
    const targets = scanTargets(built, () => 'nothing here');
    expect(targets.map(([label]: [string, string]) => label)).toEqual(['index.html', 'built paths']);
    expect(findNames(targets, ['secret-tool', 'other-tool', 'third-tool', 'fourth-tool'])).toEqual(['built paths: secret-tool', 'built paths: other-tool', 'built paths: third-tool', 'built paths: fourth-tool']);
  });
});

describe('the positive control', () => {
  const built = ['index.html', 'llms.txt', 'oneshots/some-run/index.html', 'oneshots/some-run/files/index.html'];

  it('finds a public name in file contents', () => {
    const targets = scanTargets(built, (f: string) => (f === 'llms.txt' ? 'Demos from the oneshots repository.' : ''));
    expect(contentControl(targets, ['oneshots'])).toEqual(['llms.txt: oneshots']);
  });

  it('is not satisfied by built paths alone, so a scan that read nothing fails it', () => {
    expect(contentControl(scanTargets(built, () => ''), ['oneshots'])).toEqual([]);
  });

  it('is not satisfied by a public name only in the film, which the scan does not read', () => {
    const withFilm = [...built, 'harnessviz/index.html', 'harnessviz/data.js'];
    const targets = scanTargets(withFilm, (f: string) => (f.startsWith('harnessviz/') ? 'Drawn from the harnessviz repository.' : ''));
    expect(contentControl(targets, ['harnessviz'])).toEqual([]);
  });
});

describe('the names file and its canaries', () => {
  it('separates plain names, github: canaries and common-word: exemptions, ignoring comments', () => {
    expect(parseNamesFile('# note\nlocal-tool\ngithub: secret-tool  # must be listed\ncommon-word: lantern  # ordinary word\n\n')).toEqual({
      names: ['local-tool'],
      canaries: ['secret-tool'],
      commonWords: ['lantern'],
    });
  });

  it('accepts a GitHub list that includes every canary', () => {
    expect(() => checkCanaries(['Secret-Tool', 'other'], ['secret-tool'])).not.toThrow();
  });

  it('refuses an empty or partial list, and a file with no canary', () => {
    expect(() => checkCanaries([], ['secret-tool'])).toThrow(/can't see private repositories secret-tool/);
    expect(() => checkCanaries(['other'], ['secret-tool'])).toThrow(/secret-tool/);
    expect(() => checkCanaries(['secret-tool'], [])).toThrow(/no `github:` canary/);
  });
});

describe('the token behind the GitHub list', () => {
  it('accepts a classic or OAuth token with the repo scope', () => {
    expect(() => checkScopes('HTTP/2.0 200 OK\nX-Oauth-Scopes: gist, repo, workflow\n\n{}')).not.toThrow();
  });

  it('refuses a token without repo, or one that reports no scopes (fine-grained, app)', () => {
    expect(() => checkScopes('HTTP/2.0 200 OK\nX-Oauth-Scopes: public_repo, gist\n\n{}')).toThrow(/repo scope/);
    expect(() => checkScopes('HTTP/2.0 200 OK\nX-Accepted-Oauth-Scopes: repo\n\n{}')).toThrow(/repo scope/);
  });
});

describe('explicit published application brands', () => {
  const base = { name: 'approved-widget', kind: 'web', description: 'A synthetic app.' };
  const apps = [{ ...base, url: 'https://example.com/approved-widget', publishedBrand: true }];

  it('permits the curated brand and exact live destination while still finding unrelated names', () => {
    expect(findPrivateNames([
      ['index.html', '<h3>Approved-Widget</h3><a href="https://example.com/approved-widget">Visit site</a> secret-tool'],
    ], ['approved-widget', 'secret-tool'], apps)).toEqual(['index.html: secret-tool']);
  });

  it('permits an exact live URL with the brand in its hostname, without exempting a longer destination', () => {
    const host = [{ ...base, url: 'https://approved-widget.example.com', publishedBrand: true }];
    expect(findPrivateNames([['index.html', '<a href="https://approved-widget.example.com">approved-widget</a>']], ['approved-widget'], host)).toEqual([]);
    expect(findPrivateNames([['index.html', '<a href="https://approved-widget.example.com/source">Source</a>']], ['approved-widget'], host)).toEqual(['index.html: approved-widget']);
  });

  it('does not permit source associations, other destinations or built paths for a published brand', () => {
    // WHY: Synthetic destinations exercise the policy without publishing the live allowlist.
    expect(findPrivateNames([
      ['source.html', '<a href="https://github.com/example/approved-widget">Source</a>'],
      ['other.html', 'https://other.example/approved-widget'],
      ['suffix.html', 'https://example.com/approved-widget/source'],
      ['bare.html', 'github.com/example/approved-widget'],
      ['escaped.json', String.raw`{"source":"https:\/\/github.com/example/approved-widget"}`],
      ['relative.html', '//github.com/example/approved-widget'],
      ['local.html', '<a href="/source/approved-widget">Source</a>'],
      ['markdown.md', '[Source](/source/approved-widget)'],
      ['built paths', 'images/approved-widget.png'],
    ], ['approved-widget'], apps)).toEqual([
      'source.html: approved-widget', 'other.html: approved-widget', 'suffix.html: approved-widget',
      'bare.html: approved-widget', 'escaped.json: approved-widget',
      'relative.html: approved-widget', 'local.html: approved-widget',
      'markdown.md: approved-widget', 'built paths: approved-widget',
    ]);
  });

  it('keeps path and source references protected across arbitrary text formats', () => {
    const texts: [string, string][] = [
      ['styles.css', '.preview { background: url(/source/approved-widget.png) }'],
      ['srcset.html', '<img srcset="/source/approved-widget.png 2x">'],
      ['data.html', '<div data-source="/source/approved-widget">'],
      ['reference.md', '[repo]: /source/approved-widget'],
      ['script.js', 'const source = "/source/approved-widget";'],
      ['plain.txt', 'Private source repository: example/approved-widget'],
      ['windows.txt', String.raw`Source: example\approved-widget`],
      ['filename.html', '<img srcset="approved-widget.png 2x">'],
    ];
    expect(findPrivateNames(texts, ['approved-widget'], apps)).toEqual(texts.map(([file]) => `${file}: approved-widget`));
  });

  it('permits a display form of the approved brand, while every form stays guarded in destinations', () => {
    expect(findPrivateNames([['index.html', '<h3>Approved Widget</h3>']], ['approved-widget'], apps)).toEqual([]);
    expect(findPrivateNames([['index.html', '<a href="https://github.com/example/approved_widget">Source</a>']], ['approved-widget'], apps)).toEqual(['index.html: approved-widget']);
    expect(findPrivateNames([['built paths', 'images/ApprovedWidget.png']], ['approved-widget'], apps)).toEqual(['built paths: approved-widget']);
  });

  it('requires explicit permission and a live URL, and matches only the complete brand', () => {
    const texts: [string, string][] = [['index.html', 'approved-widget secret-tool approved-widget-internal']];
    expect(findPrivateNames(texts, ['approved-widget'], [{ ...base, url: apps[0].url }])).toEqual(['index.html: approved-widget']);
    expect(findPrivateNames(texts, ['approved-widget'], [{ ...base, publishedBrand: true }])).toEqual(['index.html: approved-widget']);
    expect(findPrivateNames(texts, ['approved-widget-internal', 'secret-tool'], apps)).toEqual(['index.html: approved-widget-internal', 'index.html: secret-tool']);
  });
});

describe('a product named without a link', () => {
  const named = [{ name: 'Widget AI', kind: 'in development', description: 'A synthetic app.', publishedName: true }];

  it('permits only its display name', () => {
    expect(findPrivateNames([['index.html', '<h3>Widget AI</h3> secret-tool']], ['widget-ai', 'secret-tool'], named)).toEqual(['index.html: secret-tool']);
  });

  it('permits only the display text itself, so the slug or another form in ordinary text is still found', () => {
    expect(findPrivateNames([['llms.txt', '- Widget AI: in development. Source repository: widget-ai']], ['widget-ai'], named)).toEqual(['llms.txt: widget-ai']);
    expect(findPrivateNames([['index.html', '<p>WidgetAI and Widget AI</p>']], ['widget-ai'], named)).toEqual(['index.html: widget-ai']);
  });

  it('guards every destination and built path that names it', () => {
    expect(findPrivateNames([
      ['index.html', '<a href="https://example.com/widget-ai">Widget AI</a>'],
      ['plain.txt', 'Source: example/widgetai'],
      ['built paths', 'images/widget_ai.png'],
    ], ['widget-ai'], named)).toEqual(['index.html: widget-ai', 'plain.txt: widget-ai', 'built paths: widget-ai']);
  });

  it('does not exempt the display text inside a link destination', () => {
    const spaced = [{ name: 'Widget Forge', kind: 'web', description: 'A synthetic app.', publishedName: true }];
    expect(findPrivateNames([['index.html', '<a href="/source/Widget Forge/">Widget Forge</a>']], ['widget-forge'], spaced)).toEqual(['index.html: widget-forge']);
  });

  it('scans complete destination values, spaces included, before exempting the display text', () => {
    const spaced = [{ name: 'Widget Forge', kind: 'web', description: 'A synthetic app.', publishedName: true }];
    expect(findPrivateNames([
      ['app.js', 'const u = "/assets/Widget Forge";'],
      ['style.css', ".x { background: url('/img/Widget Forge.png') }"],
      ['page.html', "<img src='/img/Widget Forge.png'>"],
      ['ok.html', '<h3>Widget Forge</h3><a href="/workshop/">Workshop</a>'],
      ['between.html', '<a class="card" href="/apps/"><h3>Widget Forge</h3><span class="kind">web / app</span></a>'],
    ], ['widget-forge'], spaced)).toEqual(['app.js: widget-forge', 'style.css: widget-forge', 'page.html: widget-forge']);
  });

  it('needs the explicit flag', () => {
    const unflagged = [{ name: 'Widget AI', kind: 'in development', description: 'A synthetic app.' }];
    expect(findPrivateNames([['index.html', '<h3>Widget AI</h3>']], ['widget-ai'], unflagged)).toEqual(['index.html: widget-ai']);
  });
});

describe('common-word prose exemptions', () => {
  it('permits an exempted common word in prose and prose slash pairs while still finding unrelated names', () => {
    expect(findPrivateNames([
      ['index.html', '<p>Light leaves the desk/lantern and crosses the room. secret-tool</p>'],
    ], ['lantern', 'secret-tool'], [], ['lantern'])).toEqual(['index.html: secret-tool']);
  });

  it('still guards every URL, link, path, owner slug and built filename that names the common word', () => {
    const texts: [string, string][] = [
      ['github.html', '<a href="https://github.com/example/lantern">Lantern</a>'],
      ['escaped.json', String.raw`{"repo":"https:\/\/github.com\/example\/lantern"}`],
      ['local.html', '<a href="/source/lantern">Source</a>'],
      ['markdown.md', '[Source](/projects/lantern)'],
      ['home.html', '<code>~/lantern</code>'],
      ['dot.html', '<code>./lantern</code>'],
      ['parent.html', '<code>../lantern</code>'],
      ['multi.txt', 'Path: dev/projects/lantern'],
      ['win.txt', String.raw`Source: example\lantern`],
      ['asset.html', '<img src="lantern.png">'],
      ['built paths', 'images/lantern.webp'],
    ];
    expect(findPrivateNames(texts, ['lantern'], [], ['lantern'])).toEqual(texts.map(([file]) => `${file}: lantern`));
    expect(findPrivateNames([['plain.txt', 'Repository: example/lantern']], ['lantern', 'example/lantern'], [], ['lantern'])).toEqual(['plain.txt: example/lantern']);
  });

  it('blocks the common word in prose when it is not exempted', () => {
    expect(findPrivateNames([['index.html', '<p>A glass lantern.</p>']], ['lantern'], [], [])).toEqual(['index.html: lantern']);
  });
});
