// Author: Minakus
// Rebuild docs/demo.gif (needs ffmpeg). The cards and the terminal text are real shotnote output:
// a throwaway project is captured, its button colour is changed, and it is captured again.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findBrowser, launch } from '../src/browser.js';
import { capture } from '../src/capture.js';
import { ansiToHtml } from '../src/terminal.js';

const OLD = '#0f6f7f';
const NEW = '#c2410c';
const path = (relative) => fileURLToPath(new URL(relative, import.meta.url));
const work = mkdtempSync(join(tmpdir(), 'shotnote-gif-'));
const recipe = '<!-- shot url=./demo.html selector=".card" width=480 dark -->';
copyFileSync(path('../examples/demo.html'), join(work, 'demo.html'));
writeFileSync(join(work, 'README.md'), `${recipe}\n![Card](docs/card.png)\n`);

const shotnote = () => execFileSync(process.execPath, [path('../bin/shotnote.js')],
  { cwd: work, encoding: 'utf8', env: { ...process.env, FORCE_COLOR: '1' } });
const cards = () => ['card', 'card-dark'].map((name) =>
  `data:image/png;base64,${readFileSync(join(work, 'docs', `${name}.png`)).toString('base64')}`);

shotnote();
const before = cards();
writeFileSync(join(work, 'demo.html'),
  readFileSync(join(work, 'demo.html'), 'utf8').replace(`--accent: ${OLD}`, `--accent: ${NEW}`));
const output = shotnote().trimEnd();
const after = cards();

const escape = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const frame = ({ color, typed, done }) => `<!doctype html><meta charset="utf-8"><style>
body{margin:0;width:960px;height:420px;background:#dfe8ea;color:#10262d;font:14px "Segoe UI",system-ui,sans-serif;
  display:grid;grid-template-columns:400px 1fr;grid-template-rows:180px 1fr;gap:14px;padding:16px;box-sizing:border-box}
section{background:#fdfefe;border-radius:10px;overflow:hidden;min-height:0}
h2{margin:0;padding:9px 16px;font-size:13px;border-bottom:1px solid #cddadd;color:#54707a}
pre{margin:0;padding:12px 16px;font:14px/1.6 "Cascadia Mono",Consolas,monospace;white-space:pre-wrap}
mark{background:${color === NEW ? '#fde4a8' : 'transparent'};color:inherit}
i{display:inline-block;width:11px;height:11px;border-radius:3px;background:${color};margin-right:4px}
.term{background:#141c24;color:#d5dee6}.term h2{color:#8696a4;border-color:#2d3b47}
.term pre{font-size:12.5px}
.readme{grid-column:2;grid-row:1/3}
.readme pre{font-size:11.5px;color:#54707a}
.cards{display:flex;gap:14px;justify-content:center;padding:6px 14px}
.cards img{width:244px}
</style>
<section><h2>demo.html</h2><pre>:root {
  <mark>--accent: <i></i>${color};</mark>
  --card: #fdfefe;
}</pre></section>
<section class="readme"><h2>README.md</h2><pre>${escape(recipe)}
![Card](docs/card.png)</pre>
<div class="cards">${(done ? after : before).map((src) => `<img src="${src}">`).join('')}</div></section>
<section class="term"><h2>terminal</h2><pre>$ ${typed}${done ? `\n${ansiToHtml(output).replace(/\(README[^)]*\)/g, '')}` : ''}</pre></section>`;

// [state, seconds on screen]
const command = 'shotnote';
const frames = [
  [{ color: OLD, typed: '', done: false }, 1.6],
  [{ color: NEW, typed: '', done: false }, 1.4],
  ...[2, 4, 6, 8].map((n) => [{ color: NEW, typed: command.slice(0, n), done: false }, 0.15]),
  [{ color: NEW, typed: command, done: false }, 0.6],
  [{ color: NEW, typed: command, done: true }, 3],
];

const browser = await launch(findBrowser());
let list = '';
try {
  for (const [i, [state, seconds]] of frames.entries()) {
    const shot = { width: 960, height: 420, scale: 1, steps: [] };
    const { png } = await capture(browser.cdp, shot, { html: frame(state), scheme: 'light' });
    writeFileSync(join(work, `${i}.png`), png);
    list += `file '${i}.png'\nduration ${seconds}\n`;
  }
} finally {
  await browser.close();
}
// The concat demuxer ignores the last duration unless the last file is listed again.
writeFileSync(join(work, 'list.txt'), `${list}file '${frames.length - 1}.png'\n`);
mkdirSync(path('../docs'), { recursive: true });
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', join(work, 'list.txt'),
  '-vf', 'split[a][b];[a]palettegen=stats_mode=full[p];[b][p]paletteuse=dither=none',
  '-fps_mode', 'vfr', '-loop', '0', path('../docs/demo.gif')]);
rmSync(work, { recursive: true, force: true });
console.log('wrote docs/demo.gif');
