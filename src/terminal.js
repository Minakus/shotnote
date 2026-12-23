// Author: Minakus
// Draw saved terminal output (with ANSI colours) as a terminal window. Nothing is executed.

const THEMES = {
  light: { bg: '#f4f7f9', bar: '#e6ecf0', line: '#cfd8df', fg: '#1f2a33', mute: '#5d6b77',
    ansi: ['#1f2a33', '#b4232f', '#1a7340', '#8a5a00', '#1d55b8', '#8a3a9b', '#0b6f7c', '#6b7782'] },
  dark: { bg: '#141c24', bar: '#1c2731', line: '#2d3b47', fg: '#d5dee6', mute: '#8696a4',
    ansi: ['#8696a4', '#ff7b82', '#6fd195', '#e8bc60', '#7fb0ff', '#d79be6', '#63d0dc', '#eef3f7'] },
};
const MAX_LINES = 500;

export function readText(buffer) {
  // PowerShell 5 writes UTF-16 when you redirect output with ">".
  if (buffer[0] === 0xff && buffer[1] === 0xfe) return buffer.toString('utf16le', 2);
  return buffer.toString('utf8').replace(/^\uFEFF/, '');
}

const escape = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function color(codes, theme) {
  if (codes[0] === 2) return `rgb(${codes.slice(1, 4).map(Number).join(',')})`;
  const n = codes[1];
  if (n < 16) return theme.ansi[n % 8];
  const level = (v) => (v ? 55 + v * 40 : 0);
  if (n < 232) return `rgb(${[36, 6, 1].map((d) => level(Math.floor((n - 16) / d) % 6)).join(',')})`;
  return `rgb(${Array(3).fill(8 + (n - 232) * 10).join(',')})`;
}

function applyCodes(style, codes, theme) {
  for (let i = 0; i < codes.length; i++) {
    const code = codes[i];
    if (code === 0) for (const key of Object.keys(style)) delete style[key];
    else if (code === 1) style['font-weight'] = 700;
    else if (code === 2) style.opacity = 0.65;
    else if (code === 3) style['font-style'] = 'italic';
    else if (code === 4) style['text-decoration'] = 'underline';
    else if (code === 22) { delete style['font-weight']; delete style.opacity; }
    else if (code === 23) delete style['font-style'];
    else if (code === 24) delete style['text-decoration'];
    else if (code === 39) delete style.color;
    else if (code === 49) delete style.background;
    else if (code === 38 || code === 48) {
      const size = codes[i + 1] === 2 ? 4 : 2;
      style[code === 38 ? 'color' : 'background'] = color(codes.slice(i + 1, i + 1 + size), theme);
      i += size;
    } else if ((code >= 30 && code <= 37) || (code >= 90 && code <= 97)) style.color = theme.ansi[code % 10];
    else if ((code >= 40 && code <= 47) || (code >= 100 && code <= 107)) style.background = theme.ansi[code % 10];
  }
}

export function ansiToHtml(text, theme = THEMES.dark) {
  const lines = text.replace(/\r\n/g, '\n').replace(/\n+$/, '').split('\n');
  if (lines.length > MAX_LINES) {
    throw new Error(`terminal text has ${lines.length} lines, the limit is ${MAX_LINES}`);
  }
  // A carriage return redraws the line (progress bars): keep what ends up on screen.
  const clean = lines.map((line) => line.replace(/\r+$/, '').split('\r').pop()).join('\n')
    .replace(/\x1b\][^\x07\x1b]*(\x07|\x1b\\)/g, '')
    .replace(/\x1b(?!\[[\d;]*m)(\[[\d;?]*[ -/]*[@-~]|.)/g, '');
  const style = {};
  let html = '';
  clean.split(/\x1b\[([\d;]*)m/).forEach((part, i) => {
    if (i % 2) applyCodes(style, part.split(';').map(Number), theme);
    else if (part) {
      const css = Object.entries(style).map(([k, v]) => `${k}:${v}`).join(';');
      html += css ? `<span style="${css}">${escape(part)}</span>` : escape(part);
    }
  });
  return html;
}

export function terminalPage(text, { scheme, title = 'terminal' }) {
  const theme = THEMES[scheme];
  return `<!doctype html><meta charset="utf-8"><style>
body{margin:0;background:transparent}
figure{margin:0;display:inline-block;min-width:420px;max-width:100vw;box-sizing:border-box;
  background:${theme.bg};border:1px solid ${theme.line};border-radius:10px;overflow:hidden}
figcaption{background:${theme.bar};border-bottom:1px solid ${theme.line};color:${theme.mute};
  font:600 13px/1 system-ui,sans-serif;padding:11px 18px}
pre{margin:0;padding:16px 18px;color:${theme.fg};white-space:pre-wrap;overflow-wrap:anywhere;
  font:14px/1.55 "Cascadia Mono",Consolas,Menlo,"DejaVu Sans Mono",monospace}
</style><figure><figcaption>${escape(title)}</figcaption><pre>${ansiToHtml(text, theme)}</pre></figure>`;
}
