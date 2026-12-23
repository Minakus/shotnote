# Good first issues

Each is about an hour of work.

1. **`pad=<px>`**: keep some page around a `selector=` shot. `src/options.js`, `measure()` in `src/page-script.js`.
2. **`hide=<selector>`**: make timestamps or cookie banners invisible before capturing. Same two files.
3. **`transparent`**: no page background behind rounded corners. See the terminal case in `src/capture.js`.
4. **`--keep-new <dir>`**: during `--check`, save the fresh pictures of stale shots so CI can upload them as artifacts. `src/run.js`, `src/cli.js`.
5. **`--json`**: print results as JSON for other tools. The `report` function in `src/cli.js`.
6. **Terminal styles**: inverse (SGR 7) and strikethrough (SGR 9). `applyCodes()` in `src/terminal.js`.
7. **A CI recipe**: a documented GitHub Actions job that retakes stale pictures and opens a pull request.
8. **`--local-only`**: block every request that does not go to shotnote's own server, for checking recipes you did not write. `Fetch.enable` in `src/capture.js`.
9. **Friendlier typos**: suggest `width` when someone writes `widht`. `src/options.js`.
