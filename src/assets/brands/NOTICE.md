# Brand marks

These SVGs identify the tools, model makers and languages the site names. They
are trademarks of their owners, used only to name them, and the site is not
affiliated with or endorsed by any of them.

Source: the brand-logo set of [Rune Icons](https://runeicons.com)
(`public/brand-logos/` at commit `c31bdf48e9cd559dd5c938e505b1e727fc460626` of
https://github.com/Runeicons/runeicons). Rune Icons' own license does not cover
these logos. Each one carries the license Rune Icons lists for it in
`constants/brand-logos.ts`:

| File | Mark | Listed license | Changes |
| --- | --- | --- | --- |
| `github.svg` | GitHub | CC0-1.0 | Fill `#181717` changed to `currentColor` so the mark takes the text color; GitHub's brand guidelines allow the mark in one solid color. |
| `codex-openai.svg` | Codex (OpenAI) | MIT | None. |
| `claude-code.svg` | Claude Code | MIT | None. |
| `antigravity-google.svg` | Antigravity (Google) | MIT | Cropped to the mark: the wordmark paths are removed and the view box is the mark's own mask region. The mark's shapes, colors and filters are unchanged. |
| `gemini.svg` | Gemini | MIT | None. |
| `cursor.svg` | Cursor | CC0-1.0 | None. |
| `openai.svg` | OpenAI | MIT | Fill `#000000` changed to `currentColor`; OpenAI's brand guidelines allow the mark in black or white. |
| `anthropic.svg` | Anthropic | CC0-1.0 | Fill `#191919` changed to `currentColor`, so the single-color mark takes the text color. |
| `python.svg` | Python | CC0-1.0 | None. |
| `typescript.svg` | TypeScript | CC0-1.0 | None. |
| `go.svg` | Go | CC0-1.0 | None. |

Three harness marks Rune Icons lacks come from two other sets, pinned by
commit:

| File | Mark | Source | License | Changes |
| --- | --- | --- | --- | --- |
| `opencode.svg` | OpenCode | [Simple Icons](https://simpleicons.org) `icons/opencode.svg` at `f2d2ed1f1615f6a07958b923cad9454c6961e352`, traced from OpenCode's own `packages/identity/mark.svg` | CC0-1.0 | `fill="currentColor"` added, since Simple Icons leaves the colour to the user. |
| `pi.svg` | Pi (the coding agent at pi.dev) | Simple Icons `icons/pi.svg` at `f2d2ed1f1615f6a07958b923cad9454c6961e352`, traced from `https://pi.dev/favicon.svg` | CC0-1.0 | `fill="currentColor"` added, as above. |
| `devin.svg` | Devin | [Lobe Icons](https://github.com/lobehub/lobe-icons) `packages/static-svg/icons/devin-color.svg` at `c71762f85b4eb965f369de91a1063cd5cebbd623` | MIT, Copyright (c) 2023 LobeHub | None. |

Rune Icons does not record a copyright holder for its MIT-listed marks. The MIT
license terms they and the Lobe Icons mark are listed under:

> Permission is hereby granted, free of charge, to any person obtaining a copy
> of this software and associated documentation files (the "Software"), to deal
> in the Software without restriction, including without limitation the rights
> to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
> copies of the Software, and to permit persons to whom the Software is
> furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in
> all copies or substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
> IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
> FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
> AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
> LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
> OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
> SOFTWARE.

## Adding a mark

Copy the SVG from one of the sources above, pinned by commit, and add its row,
recording any change. Then give it a `brand-…` id in `src/lib/brand-icons.ts`,
with the label or name prefix it stands for, and import it in
`src/lib/brand-sprite.ts`. The sprite scopes each file's ids to its symbol, so
copied files can keep their own ids. A page draws only the symbols it asks
`Sheet` for through `brands`.
