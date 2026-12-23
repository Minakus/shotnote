# Contributing

```sh
git clone <your fork>
cd shotnote
npm test        # nothing to install first
```

You need Node.js 22+ and Chrome, Edge or Chromium.

## Adding a recipe option

1. Name and validate it in `src/options.js`.
2. Make it happen in `src/capture.js` (browser side: `src/page-script.js`).
3. Add one assertion to `test/parse.test.js` and, if it changes pixels, a case in `test/e2e.test.js`.
4. Add a row to the table in `README.md` and a line in `CHANGELOG.md`.

## Ground rules

- No runtime dependencies.
- Reading a Markdown file must never run a command or touch files outside the project.
- A failure is an error with a message, never a silently wrong picture.
- Keep files under 150 lines.
- If you change how things look, run `npm run shots` and commit the images from Windows, where the current ones were taken.

Ideas to start with: [docs/good-first-issues.md](docs/good-first-issues.md).
