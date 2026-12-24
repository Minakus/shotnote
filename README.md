# shotnote

Write how a screenshot was taken right above it in your README, then retake them all with one command, light and dark.

![A button colour changes in the code, shotnote runs once, and both README screenshots update](docs/demo.gif)

```sh
node path/to/shotnote/bin/shotnote.js README.md
```

No dependencies and no browser download: it needs Node.js 22+ and the Chrome, Edge or Chromium you already have. It is not on npm yet; clone the repository, or run `npm link` inside it to get a `shotnote` command.

## A recipe next to its picture

```markdown
<!-- shot url=./examples/demo.html selector=".card" width=480 dark -->
![A tide table card](docs/card.png)
```

The first run takes `docs/card.png` and `docs/card-dark.png`, and turns the image into a `<picture>` that follows the reader's theme. Later runs only replace the PNG files.

<!-- shot url=./examples/demo.html selector=".card" width=480 dark -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/card-dark.png">
  <img alt="A tide table card" src="docs/card.png" width="362">
</picture>

## Terminal output

Save the output to a text file yourself, ANSI colours included, and point a recipe at it. shotnote draws the window; it never runs the command.

```markdown
<!-- shot term=./examples/check.txt title="release check" width=760 -->
![shotnote finding two stale pictures and retaking them](docs/terminal.png)
```

<!-- shot term=./examples/check.txt title="release check" width=760 -->
![shotnote finding two stale pictures and retaking them](docs/terminal.png)

A picture holds about 370 lines at the default `scale=2` and 750 at `scale=1`; a long line that wraps counts as several.

Many programs drop colours when redirected. `FORCE_COLOR=1 my-tool > out.txt` often brings them back.

## Fail CI when a picture is out of date

```sh
node path/to/shotnote/bin/shotnote.js --check README.md
```

Nothing is written. Exit code 1 means a picture no longer matches, 2 means a recipe failed (or none was found).

A picture is stale when its size or any pixel changed, however slightly, so `ok` means that retaking it would change nothing. There is no allowance for noise, because repeated captures of an unchanged page on one machine came out identical; [Limits](#limits) says how far that was measured.

**Check on the same operating system that took the pictures.** Windows, macOS and Linux draw text differently, and no sensible tolerance covers that. A browser update can move pixels too; retake and commit when it does.

If your pictures go through a lossy optimiser, or your CI machine draws edges a shade differently, you can loosen the check. Both options also hide real changes, and an `ok` that needed them says so:

- `--threshold 8` ignores pixels whose colour channels moved by 8 of 255 or less, and with them a slightly paler button.
- `--tolerance 0.01%` ignores that share of the picture. One changed digit in a default-size window is only about 0.004%, so this hides it.

## Recipe reference

| Option | Meaning |
|---|---|
| `url=` | A page inside your project, or an `http(s)` address such as a dev server |
| `term=` | A text file to draw as a terminal window (instead of `url=`) |
| `selector=` | Capture one element; otherwise the window |
| `full` | Capture the whole page |
| `width=` `height=` | Window size, default 1280 x 800 |
| `scale=` | Pixel density 1 to 4, default 2 |
| `dark` | Also take a `-dark.png` using `prefers-color-scheme: dark` |
| `wait=` | Milliseconds, or a selector that must become visible |
| `click=` | Click an element |
| `type="#search=tide"` | Type text into an element |
| `title=` | Title of the terminal window |

`wait`, `click` and `type` run in the order written. Quote values that contain spaces. A misspelled option is an error.

If something in your toolchain strips HTML comments, keep the recipe on the image instead:

```markdown
![Card](docs/card.png "shot: url=./demo.html selector=.card")
<img src="docs/card.png" data-shot="url=./demo.html selector=.card" alt="Card">
```

Recipes inside code (fenced or indented, also within quotes and lists) and inside HTML comments are ignored, so examples like the ones above stay examples.

A recipe comment goes on its own line above its image, inside a list item too. One that shotnote cannot use, for example inside a quote or after other text, is an error with its line number, not a silent skip. So are two recipes that write the same picture.

Command line: `--check`, `--dry-run`, `--only <part of an image path>`, `--timeout <ms>` (for each page load and each wait, default 15000), `--browser <path>` (or `SHOTNOTE_BROWSER`). `--help` lists everything.

## Safety

A README from a stranger is input, so:

- **No shell commands, ever.** This is deliberate. If a page needs a dev server, you start it, then point `url=` at it.
- Local pages, text files and images must stay inside the project (the folder with `.git`). Images must be `.png`.
- Local pages are served from a temporary server on `127.0.0.1`, not opened as `file://`, so they cannot read the rest of your disk. Dot files and dot folders such as `.env` are neither served nor read by `term=`.
- Your Markdown is only rewritten to add a light/dark `<picture>`. A file that is not UTF-8 is refused, and one that changed while shotnote was running is left alone.

A recipe can still open any web address your machine can reach, and the page's scripts run in a headless browser with a fresh profile. Look at `--dry-run` before running recipes you did not write.

## How it works

shotnote parses the Markdown, starts your browser headless with a temporary profile, and drives it over the DevTools protocol using Node's built-in WebSocket. Each shot gets its own browser context, so cookies and `localStorage` never carry over: set the viewport and colour scheme, load, run the steps, wait for fonts and images, finish animations, capture. `--check` decodes both PNGs with `node:zlib` and compares pixels.

## Limits

- Chromium-family browsers only.
- `dark` uses `prefers-color-scheme`. A site with its own theme toggle needs two recipes with a `click=`.
- No login helpers, request mocking or annotations.
- Pages with clocks, random data or endless animations drawn by script will look stale every time. Give them a fixed demo state.
- A browser that rearranges its own window during a capture returns a broken picture, tiled or partly black. Edge 159 did, by opening its favourites bar about two seconds after it started. shotnote now starts the browser without sync, which keeps that bar closed, and makes the window larger than the picture, which covers other causes up to about 20 million pixels. Since then none of 551 repeated captures differed in Edge 159 and none of 495 in Chrome 159, all on one Windows PC; macOS and Linux were not measured. Still, look at new pictures before you commit them.
- Markdown only; no AsciiDoc or reStructuredText.
- A page that opens `alert()`, `confirm()` or `prompt()` is an error; shotnote does not answer dialogs.
- A picture can be at most 16384 px a side and 100 million pixels.
- Code blocks are recognised with a small line scanner, not a full Markdown parser. Check `--dry-run` if your file nests quotes, lists and code in unusual ways.

## Similar tools

Retaking screenshots in CI and light/dark pairs are not new ideas. What shotnote does differently is keep the recipe in the Markdown, beside the picture, with nothing to install but itself.

| Tool | Where the recipe lives | Choose it when |
|---|---|---|
| [shot-scraper](https://github.com/simonw/shot-scraper) | Command line or YAML file (Python, Playwright) | You want a mature, scriptable tool with far more options |
| [heroshot](https://github.com/omachala/heroshot) | Config file, with a visual picker (TypeScript) | You want to click on elements, annotate, or use doc-site plugins |
| [rich-codex](https://github.com/ewels/rich-codex) | Markdown or YAML (Python) | You want terminal images made by actually running the commands |
| [freshshot](https://github.com/mphinance/freshshot) | JSON config (Node, Playwright) | You want Playwright's steps and locators with a perceptual diff |

Based on each project's repository page in December 2026; check them for current features.

The pictures on this page are taken by shotnote from the recipes in this file (the GIF is assembled from its captures by [`scripts/make-gif.js`](scripts/make-gif.js)).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) and the [good first issues](docs/good-first-issues.md). MIT license.
