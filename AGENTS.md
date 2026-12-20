# AGENTS.md

Personal website for Davis Gee at **davisbuilds.net**: essays, agent tooling,
oneshot demos, and readouts of real activity data. An Astro static site;
the repository is public.

## Public Repository, Private Companion

Everything committed here is public: code, tests, fixtures, comments, commit
messages and PR text. CI's Publication Hygiene workflow runs
`python3 scripts/check_publication_hygiene.py`, which fails on a literal home
path or on an email address that `.publication-hygiene.json` doesn't allow. It
doesn't cover commit messages, PR text, or the built site; the deploy's
private-name scan covers the build.

The owner's checkout also holds a gitignored **private companion repository**
at `private/`, with `docs/` linked into it (`docs -> private/docs`). It holds
the web server's config and the deploy and telemetry forced commands with
their container rehearsal (`private/server/`), checks that hold that config to
this build (`private/tests/`, run by Vitest when present), the private project
names the deploy scan adds to the owner's private GitHub repositories
(`private/names.txt`), and `docs/`: specs, plans, the operations runbook and
the backlog. Write those under `docs/` as usual; they land in the private
repository. Never copy their content, private project names, local paths or
host details into tracked files. A public clone has neither path, and
everything here builds and tests without them; only a deploy needs `private/`.

## Verification

- **Gate:** `pnpm check` (the comment ratchet, typecheck, unit tests, fixture
  build, the bad-essay build failure, e2e and the internal link check). CI
  also runs `pnpm test:browser-runtime`, `pnpm build` then
  `node scripts/check-demos.mjs` (every oneshot and game demo, and the
  harnessviz film), and the hygiene script; run those when a change touches
  the browser setup, oneshots, games, the film or tracked text.
- **Dead code:** `tests/unit/dead-code.test.ts` fails on an unused export,
  an unimported source file, a styled class or custom property that no source
  names, or an unused dependency. A name built at runtime (a status chip class,
  a token read through `v()` in `src/scripts/intro.ts`) or an owner-run script
  goes in its exception list; an exception that stops applying fails too.
- **E2E** runs Playwright against `astro preview` of the fixture build on port
  4391 (`E2E_PORT` picks another) and never reuses a running server, so a
  `pnpm dev` on 4321 can't stand in and a port already serving fails the run.
  The fixture build uses `tests/fixtures/`, never real drafts. One spec alone:
  `pnpm build:fixtures`, then
  `E2E_PORT=<port> pnpm exec playwright test tests/e2e/<spec>.ts`.
- **UI behaviour map.** Checks that drive the fixture build and assert what a
  visitor gets, not snapshots:

  | Behaviour | Where | Spec | Expected |
  | --- | --- | --- | --- |
  | Gear menu | the DG button in the header, every width | `menu.spec.ts`, `motion.spec.ts`, `phone.spec.ts` | lists every page in `PAGES` and marks the current one; hover, arrow keys, a press-and-sweep or a finger dragged across the open menu aim at a page and show its preview; a click, Enter, a tap or a release opens it (lifting a drag across the open menu opens the page it last aimed at, wherever the finger ends); the gear sits whole inside the panel down to 320 px; Escape, the gear, an outside click or a release elsewhere closes it; previews load only once it opens, for the theme and size on screen; a plain list of links without JavaScript; unfolds in 100–300 ms ease-out, at once with reduced motion |
  | Reading ruler | `#ruler` on an essay | `motion.spec.ts`, `writing.spec.ts` | the fill's `scaleX` equals `data-progress`; its width never changes |
  | Reduced motion | every page | `shell.spec.ts` | no running animations; a control confirms the detector sees the status pulse |
  | Command palette | ⌘K, `/` | `shell.spec.ts`, `palette.spec.ts` | filters, keyboard selection, announces "No matches"; matches every typed word in any order, ignoring case, accents, punctuation and extra spaces, and still finds nothing when one word matches nothing |
  | Phone layout | 390 px | `phone.spec.ts` | nothing overflows; the header stays on one row |
  | Touch targets | 390 px touch screen; desktop mouse | `targets.spec.ts` | a tap anywhere in a 44 px square around each control's centre lands on it (`pointer: coarse` only); with a mouse the controls keep their compact size |
  | harnessviz film | `/harnessviz/` (production build) | `node scripts/check-demos.mjs`; `guides.spec.ts` for the card | the page draws, plays and keeps its beat in the address; `#b=<beat>&h=<harness>` opens at that beat with that harness picked; it names `https://davisbuilds.net/harnessviz/` as its address with a share picture it serves, links home, and requests nothing off its host or outside its folder; on the fixture build the Guides card, palette and `llms.txt` lead to it |
  | UI/UX guide demos | `/guides/ui-ux-tips/` | `guides.spec.ts` | each switch changes its demo: the pulse plays only when on, a card expands and returns to its slot, a drag past the edge moves the row less than the finger (a hard stop not at all), a short fast flick dismisses the sheet only when speed counts, and the forgiving phone field stores E.164 |

- **UI changes:** also check the page in a real browser at desktop width and
  at 390 px, in light and dark, and with reduced motion on.
- **Toolchain:** TypeScript stays on 6 because `astro check` doesn't support 7
  yet. Build-script approvals and the 7-day release quarantine live in
  `pnpm-workspace.yaml`; pnpm 11 ignores the `package.json` `pnpm` field.
- **Deploys are manual and owner-only** (`scripts/deploy.mjs` deploys
  `origin/main`, `scripts/rollback.mjs` restores the previous release; the
  private runbook has the procedure). Merging to `main` doesn't deploy. A
  deploy first confirms that the required checks (the final job of each
  workflow that runs on a push to `main`) succeeded in a push run of exactly
  the commit it ships; `--allow-untested` skips that. A branch has no such
  run (its pull-request runs test its merge into `main`), so
  `--allow-branch` needs `--allow-untested` too.

## Implementation Guardrails

- **Public output, private inputs.** Anything that reaches the built site is
  public. Never ship private repository names, session or prompt content, file
  paths, unpublished essays, or credentials. `scripts/deploy.mjs` refuses a
  build that names any of the owner's private projects; the list is read at
  deploy time, never stored here.
- **Essays are the owner's words.** Agents may set up, format, and validate
  essays. They don't draft or rewrite essay prose, and they don't set an
  essay's `published` date without the owner's say-so.
- **Numbers show their source and age.** Never hard-code a telemetry value into
  a page. An unavailable source renders as "unavailable", never as zero.
- **Deploys touch only this site's docroot,** through a limited deploy
  identity. Anything needing root on the server needs the owner's approval
  each time.
- **Links to other sites open in a new tab** via `src/middleware.ts`, so
  components and essay Markdown don't set `target` or `rel` themselves.

## Gear Menu

- `PAGES` in `src/lib/site.ts` is the one list of pages: the menu, its previews
  and the palette all read it.
- `scripts/capture-menu.mjs` ends both builds. It opens every page of `dist/`
  in Chrome and writes light and dark, desktop and phone previews to
  `dist/menu/`, so a build needs the patched Chrome that the e2e tests use.
  `pnpm dev` has no previews; the menu works without them.
- The captured pages have no telemetry, so the capture hides those readings
  rather than show them as unavailable.

## Essays

- One Markdown file per essay in `src/content/writing/`; the file name is the
  slug. `src/lib/essay-schema.ts` enforces frontmatter, and unknown keys fail
  the build. `published` is the day the essay went public, not a schedule: a
  date more than one day after today (UTC) fails the import and the build.
- Margin notes are Markdown footnotes turned into margin notes by
  `rehype-sidenotes`, so Markdown runs on Astro's `unified()` processor rather
  than the default Sätteri.
- Essays are written in Obsidian and copied in with
  `node scripts/import-essay.mjs "<note>.md"` (`--dry-run` previews). It drops
  vault-only keys and the `writing` tag, and refuses blank fields, schema
  failures, `ai-generated` notes, Obsidian-only syntax (wikilinks, embeds,
  highlights, `%%` comments, callouts, inline footnotes, block identifiers),
  relative links to other notes, and HTML comments, which Obsidian hides but
  the page source and Markdown copy would publish. Comments are found by
  `src/lib/html-comments.ts` both in each raw HTML block and in the rendered
  page, so the enclosing markup decides; the build fails on one too (the
  `remark-no-html-comments` plugin and the collection loader). Edit the note,
  not the copy, and re-run it.
  The copy's first frontmatter line is a comment naming the source note by file
  name only, never its vault folders; the import refuses to replace an essay
  from a differently named note, refuses while the vault holds two live notes
  with the same file name, and never imports from a hidden folder such as the
  trash.
- `getPublishedEssays()` in `src/lib/writing.ts` is the only way pages, the
  feed and the palette read essays. Keep it that way.

## Oneshots

- Runs come from `davisbuilds/oneshots` at the commit pinned in
  `src/data/oneshots.lock.json`; `pnpm dev` and `pnpm build` sync them first
  (`pnpm sync` alone) into gitignored `src/generated/oneshots/` and
  `public/oneshots/`.
- **Bumping the lock** is a reviewed commit: edit the lock, run `pnpm sync`
  and read the demo files changed since the lock at HEAD (`--since <sha>` for
  another baseline), then `pnpm build` and `node scripts/check-demos.mjs`,
  which plays every demo in its sandbox and fails on any off-host request,
  error or blank frame.
- **Briefs** show up to the oneshots `<!-- after delivery -->` line
  (`splitBrief` in `src/lib/oneshots/sync.ts`). A repeated or differently
  cased or spaced marker fails the sync; other typos pass, so read the run page
  after a lock bump.
- **Demos are untrusted code.** They run only in `sandbox="allow-scripts"`
  frames (`DEMO_SANDBOX`) behind a CSP (`DEMO_CSP`) that blocks their web
  requests to other hosts. A new CDN file or font goes into
  `src/lib/oneshots/vendor-map.ts` from a pinned package; anything unmapped
  fails the sync.
- **A demo is served as one page.** The host's bot check answers any request
  without its cookie with a challenge page, and a sandboxed frame never sends
  that cookie. So the sync writes scripts, plain stylesheets and fonts into the
  page. An external module entry is bundled from relative `.js` and `.mjs`
  imports confined to its run, and local TTF or WOFF2 files referenced by
  stylesheets are embedded as data URLs. The lock bump's source review includes
  those modules and fonts. Local previews have no bot check, so `check-demos`
  fails any second request.
- **Animated previews** (WebP or GIF) play in a run's figures. The sync also
  writes each one's first frame as `still-…webp`, which the page shows with
  reduced motion.
- **Link previews** use a 1200×630 crop of the run's hero
  (`src/lib/oneshots/social.ts`) as `og:image` with a large `twitter:card`.
  Cards won't render live while the bot check answers preview fetchers.

## Games

- Each game is its own public repository, pinned by commit in
  `src/data/games.ts` with the facts its card and page show; its `tagline`
  is the card's line and the page's subtitle. The page is the game alone: the
  subtitle, the details panel and the play area; the run's figures, brief and
  manifest stay on GitHub. `pnpm dev` and
  `pnpm build` sync them after the oneshots (`pnpm sync:games` alone) into
  gitignored `src/generated/games/` and `public/games/`; fixture builds read
  `tests/fixtures/games/`.
- A game repository has a oneshots-style `run.toml`, `brief.md` and
  `preview/` at its root. Its demo is collected exactly like a oneshot's and
  served at `/games/<slug>/files/` in the same sandbox, so the server needs
  the same sandbox CSP for that path. `preview/clip.mp4`, if present, is the
  card's muted loop: an MP4 under 4 MiB, played only while on screen and never
  with reduced motion.
- **Bumping a game** follows the oneshots lock bump: change the `sha`, read the
  game's changes since the old one, then `pnpm build` and
  `node scripts/check-demos.mjs`, which plays games too.
- A game that began as a oneshot keeps its run in the oneshots stats and the
  autonomy plot, whose point links to the game. It leaves the oneshots cards,
  Home, the Workshop mosaic and the oneshots part of `llms.txt`, and its old
  `/oneshots/<slug>/` and `/play/` URLs redirect to `/games/<slug>/`. The
  oneshots sync writes no demo files or images for it, so its demo is served
  (and played by `check-demos`) only under `/games/`.

## Guides

- `src/data/guides.ts` lists the guides for `/guides/`, the palette and
  `llms.txt`, and holds the UI/UX guide's text and sources. Each guide is a
  page under `src/pages/guides/` with its own stylesheet and script; the UI/UX
  guide's classes start with `ux-` so they never meet the site's own.
- Demos run in the page, not a sandbox, and use the site's tokens, so they
  follow the theme and the global reduced-motion rule.
- A guide's `href` is its address; every guide but the film is a page under
  `/guides/`.

## harnessviz Film

- "One Turn", the animated film from the public `davisbuilds/harnessviz`
  repository, is the second guide, served at `/harnessviz/`. `FILM` in
  `src/data/harnessviz.ts` pins it by full commit SHA. `pnpm dev` and
  `pnpm build` copy it after the games (`pnpm sync:harnessviz` alone) into
  gitignored `public/harnessviz/`: `prototypes/film.html` as `index.html`, with
  `prototypes/data.js` and `prototypes/film/` beside it. harnessviz promises
  that those three paths are the whole film at any commit on its `main`, with
  nothing to build (its `docs/system/ARCHITECTURE.md`). Fixture builds read
  `tests/fixtures/harnessviz/`, which never touches the network.
- The sync (`src/lib/harnessviz.ts`) fails on a missing path, a link or special
  file, a `<base>`, anything the page loads from another host, from outside its
  folder or that isn't part of the film, and a script that calls `fetch`,
  dynamic `import`, a worker, `WebSocket`, `EventSource`, `sendBeacon` or
  `XMLHttpRequest`. That script check is a pattern match; the real-film check
  below is the authority.
- **It is a first-party page, not a sandboxed demo.** The film keeps its beat
  and harness in the address (`/harnessviz/#b=34&h=codex`), which a sandboxed
  frame couldn't read, so it is served as an ordinary static page: no sandbox
  CSP, the site's normal cache headers, and `/harnessviz` redirects to
  `/harnessviz/` like any site folder (its scripts and fonts are relative to it).
  It has no site header; its own header links home. Its canonical address and
  share picture name `https://davisbuilds.net/harnessviz/`; the sitemap lists it
  through `customPages` in `astro.config.mjs`.
- **Bumping the pin** is a reviewed commit, like a game's: in a clone of
  harnessviz, read
  `git diff <old>..<new> -- prototypes/film.html prototypes/film data src/data/assembly.ts`
  (`prototypes/data.js` is generated from `data/` and `src/data/assembly.ts`,
  and harnessviz's `pnpm check` holds it to them, so read those rather than the
  bundle). Then change the `sha`, run `pnpm build` and
  `node scripts/check-demos.mjs`, which plays the film on the production build,
  and update the guide card's chapter count and running time in
  `src/data/guides.ts` if they changed (the film's `window.Film.chapters` and
  `window.Film.DUR`, in seconds at 1×).
- **The deploy's private-name scan doesn't read the film's copied files**
  (`isFilmFile` in `scripts/lib/private-names.mjs`), on the same grounds as demo
  files: they are copied verbatim from a public repository whose changes the
  pin bump reviews, and its data quotes upstream projects' own terms, one of
  which matches a private project name. Their paths are still scanned, and so
  is anything else under `harnessviz/`.

## Workshop

- `src/data/parts.ts` lists public repositories only, plus products the owner
  chose to name (Habits AI, without a link). Its `APPS` drives the Workshop
  catalogue, featured Home cards and `llms.txt`; `url` is the live
  destination, and `repo` is optional and always public.
- `/systems/` serves a static redirect to `/workshop/` so legacy links and the
  vhost's `/projects/` redirect keep working until the vhost is updated.
- A `publishedBrand` exception needs the owner's explicit permission and
  publishes only that display name and curated live URL, never source URLs;
  other destinations and built paths stay guarded. `publishedName` is the
  same permission for a product with no link (Habits AI): only the display
  name. The deploy scan matches a private name of two or more words (8 or
  more letters joined) in any case and with a hyphen, underscore, space or
  nothing between the words, so an unapproved display name fails it.
- Dates come from GitHub (`src/lib/github.ts`), never from the file. A part
  that isn't a public repository fails the production build; fixture builds
  read `tests/fixtures/github/repos.json`.

## Home Intro

- On a first visit a pixel crew builds Home's first screen, then the page
  fades in (3 s). An inline script in `src/pages/index.astro` decides before
  first paint. It never plays with reduced motion, a `#…` link, unreadable
  storage, or `navigator.webdriver`; `/?intro` forces it, and the page shows
  after 5 s if the script never runs.
- `src/lib/intro.ts` plans the choreography from the page's own selectors, so
  a Home layout change changes the intro with it.
- Playwright sets `navigator.webdriver`, so tests see the plain page;
  `tests/e2e/intro.spec.ts` opts in with an init script.

## Telemetry

- One document, `/telemetry.json`, read in the browser by
  `src/scripts/telemetry-reader.ts`. `src/lib/telemetry-schema.ts` is its
  allowlist; a new field or label goes there first, or validation fails.
- `node scripts/telemetry/snapshot.mjs --dry-run` reads GitHub (the `gh`
  login) and this host's agentmonitor and prints a validated document;
  `scripts/telemetry/validate.mjs` checks any document (`--previous` applies
  the year-to-date rule). A year-to-date drop needs
  `--accept-decrease "<reason>"`; the document records only the previous total
  and when, and the reason stays in the snapshot's local state directory. A
  dry run never records the reason, so `scripts/telemetry/upload.mjs` refuses
  a newly accepted decrease that has no matching local entry.
- The page applies the snapshot's own age rules (`asOf`, thresholds in the
  schema module) to the document it is served: a reading dims after 3 hours
  and a host is named as quiet after 48. Age alone never hides a reading: the
  page shows the latest snapshot with its date, however old. "Unavailable" means
  a source was never read, failed its checks, or was published that way.
- The snapshot publishes every timestamp rounded down to the hour
  (`toPublished`), carried readings included, so the document never records
  when within the hour it was run. Ages read in whole hours and days, and
  are counted from the published hour, so a reading can dim up to an hour
  early. The uploader matches an accepted decrease to its local reason by hour.
- A schema change bumps `SCHEMA_VERSION`; `upgradeDocument` keeps the previous
  version readable by the page and usable as the snapshot's baseline. Deploy
  the new reader before uploading a new-version document. An older reader
  can't read a newer document, so a site rollback past a bump shows every
  readout as unavailable. The first upload of a new version keeps the last
  older-version document locally, and `upload.mjs --restore-schema <n>`
  re-uploads it (without its decrease record) for the rolled-back reader; a
  normal upload refuses an older-version document.
- Fixtures never ship: the build has no `telemetry.json`, e2e tests serve
  `tests/fixtures/telemetry/` through a route, and a site deploy never writes
  the document.

## Working Agreement

- **Clarify before building** when a request is vague, contradictory, or skips a
  key decision; clear, well-scoped requests need no interview.
- **Comments.** Don't add code comments. The one exception is a decision record:
  start it with `WHY:` and state a non-obvious reason the code can't express.
  Never justify a shortcut in a comment; fix it or record it in
  `docs/project/BACKLOG.md`. `python3 scripts/check_comments.py` enforces a
  ratchet: after deleting comments run it with `--update`, and never raise a
  count in `.comment-baseline.json`.
- **Fix small issues now; backlog the rest.** Fix simple, quick, or blocking
  issues in this repo as part of the current change and call them out. Record in
  `docs/project/BACKLOG.md` only what can't be finished now or needs the
  maintainer's decision; don't open a branch or PR just for a backlog entry.
- **Keep docs current** when a change makes a documented contract, boundary,
  procedure, or direction stale, including a spec's lifecycle `status` and the
  runbook when the deploy procedure changes.
- **Planning and continuity.** Reuse clear task context; save planning docs when
  decisions, acceptance, or coordination need persistence. Leave a brief handoff
  only when needed to resume unfinished work. Commit shared docs and keep status
  current. Before archiving, preserve lasting decisions and open work in
  maintained docs and repair links.
- **TDD:** red/green for features, major refactors and large changes; the red
  test must fail on the behavior, not on a missing symbol. For smaller edits, run
  the relevant existing checks.
- **Commit and push.** Commit coherent chunks, staging by explicit path. Push
  your task branch and open a PR once the work is complete and the local gate
  passes; don't push directly to `main`.
- **Merge** only under the standing merge authority in the maintainer's
  workspace instructions, or when the maintainer asks. Without those
  instructions in context, leave the PR for the maintainer.
- **Re-ground after compaction** in source, this file, the owning docs, and
  recent commits. A summary and your own earlier proposals are not user approval.
- CI runs on GitHub-hosted runners only; never point a workflow at a
  self-hosted runner.

## Git

Merge with a merge commit, or rebase when clean commits read better; squash is
disabled and merged branches are deleted. `main` requires the `test` (Site
checks) and `check` (Publication Hygiene) jobs; renaming either means updating
branch protection in the same change. Site checks' `test` job only requires
its gate and demo jobs, which run in parallel; add any new Site checks job to
its `needs`.
