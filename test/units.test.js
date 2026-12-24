// Author: Minakus
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { deflateSync } from 'node:zlib';
import { candidates, findBrowser } from '../src/browser.js';
import { compare } from '../src/compare.js';
import { insideRoot, outputPath, projectRoot } from '../src/paths.js';
import { serve } from '../src/server.js';
import { findShots } from '../src/parse.js';
import { duplicates } from '../src/run.js';
import { decodePng } from '../src/png.js';
import { ansiToHtml } from '../src/terminal.js';
import { decode } from '../src/files.js';

const temp = mkdtempSync(join(tmpdir(), 'shotnote test '));
after(() => rmSync(temp, { recursive: true, force: true }));

// An RGB test image: every row uses filter 0.
function png(width, height, paint = () => [200, 200, 200]) {
  const raw = [];
  for (let y = 0; y < height; y++) {
    raw.push(0);
    for (let x = 0; x < width; x++) raw.push(...paint(x, y));
  }
  const chunk = (type, data) => {
    const head = Buffer.alloc(4);
    head.writeUInt32BE(data.length);
    return Buffer.concat([head, Buffer.from(type), data, Buffer.alloc(4)]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.from(raw))), chunk('IEND', Buffer.alloc(0))]);
}

test('png: decode and reject damaged files', () => {
  const image = decodePng(png(3, 2, (x, y) => [x, y, 9]));
  assert.deepEqual([image.width, image.height, ...image.data.subarray(20, 24)], [3, 2, 2, 1, 9, 255]);
  const keyed = png(1, 1, () => [255, 0, 0]);
  const trns = Buffer.from([0, 0, 0, 6, ...Buffer.from('tRNS'), 0, 255, 0, 0, 0, 0, 0, 0, 0, 0]);
  const withKey = Buffer.concat([keyed.subarray(0, 33), trns, keyed.subarray(33)]);
  assert.equal(decodePng(withKey).data[3], 0);
  assert.throws(() => decodePng(Buffer.from('not an image')), /not a PNG/);
  assert.throws(() => decodePng(png(30, 30).subarray(0, 50)), /cut off/);
});

test('compare: any difference is stale unless the caller allows it', () => {
  const base = png(500, 500);
  const faint = png(500, 500, (x) => (x % 2 ? [201, 200, 200] : [200, 199, 200]));
  const dot = png(500, 500, (x, y) => (x === 7 && y === 7 ? [0, 0, 0] : [200, 200, 200]));
  assert.equal(compare(base, base).identical, true);
  assert.deepEqual(compare(base, faint), { stale: true, identical: false, reason: '250000 pixels changed' });
  assert.deepEqual(compare(base, dot), { stale: true, identical: false, reason: '1 pixels changed' });
  assert.equal(compare(base, faint, { threshold: 1 }).stale, false);
  assert.equal(compare(base, dot, { threshold: 1 }).stale, true);
  assert.equal(compare(base, dot, { tolerance: 0.001 }).stale, false);
  assert.match(compare(base, png(500, 501)).reason, /size changed from 500x500 to 500x501/);
  assert.match(compare(Buffer.from('broken'), base).reason, /cannot read the old image/);
});

test('paths: nothing outside the project', () => {
  const root = join(temp, 'project');
  mkdirSync(join(root, '.git'), { recursive: true });
  mkdirSync(join(root, 'docs'));
  writeFileSync(join(temp, 'secret.txt'), 'x');
  assert.equal(projectRoot(join(root, 'docs', 'a.md'), temp), root);
  assert.equal(insideRoot(root, join(root, 'docs'), '../a.png'), join(root, 'a.png'));
  assert.throws(() => insideRoot(root, root, '../secret.txt'), /outside the project/);
  assert.throws(() => insideRoot(root, root, join(temp, 'secret.txt')), /relative path/);
  assert.throws(() => insideRoot(root, root, 'file:///etc/passwd'), /relative path/);
  assert.throws(() => outputPath(root, root, 'package.json'), /\.png/);
  // A junction needs no admin rights on Windows.
  symlinkSync(temp, join(root, 'out'), 'junction');
  assert.throws(() => outputPath(root, root, 'out/a.png'), /outside the project/);
  symlinkSync(join(temp, 'not there yet'), join(root, 'dangling.png'), 'junction');
  assert.throws(() => outputPath(root, root, 'dangling.png'), /broken link/);
});

test('server: pages yes, dot files and escapes no', async () => {
  const root = join(temp, 'site');
  mkdirSync(join(root, '.secrets'), { recursive: true });
  writeFileSync(join(root, 'index.html'), 'hello');
  writeFileSync(join(root, '.env'), 'KEY=1');
  writeFileSync(join(root, '.secrets', 'k.txt'), 'k');
  symlinkSync(join(root, '.secrets'), join(root, 'alias'), 'junction');
  const server = await serve(root);
  try {
    const origin = new URL(server.urlFor(root, 'index.html')).origin;
    assert.equal(await (await fetch(`${origin}/`)).text(), 'hello');
    for (const path of ['.env', '.secrets/k.txt', 'alias/k.txt', '..%2fsecret.txt', 'none.html']) {
      assert.equal((await fetch(`${origin}/${path}`)).status, 404, path);
    }
    assert.match(server.urlFor(root, 'index.html?tab=2#top'), /\/index\.html\?tab=2#top$/);
  } finally {
    server.close();
  }
});

test('browser: Windows paths and a clear message when there is none', () => {
  const list = candidates('win32', { PROGRAMFILES: 'C:\\Program Files', LOCALAPPDATA: 'C:\\L' });
  assert.equal(list[0], 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe');
  assert.ok(list.includes('C:\\L\\Chromium\\Application\\chrome.exe'));
  assert.throws(() => findBrowser('', [join(temp, 'no-chrome')]), /No Chrome, Edge or Chromium.*SHOTNOTE_BROWSER/);
  assert.throws(() => findBrowser(join(temp, 'nope.exe')), /browser not found/);
});

test('terminal: colours, escaping, progress bars, UTF-16', () => {
  const html = ansiToHtml('\x1b[32mok\x1b[0m <b>\r\n\x1b]0;title\x07\x1b[2K10%\r100%\n');
  assert.match(html, /<span style="color:#6fd195">ok<\/span> &lt;b&gt;\n100%$/);
  assert.match(ansiToHtml('\x1b[38;5;196;1mx'), /color:rgb\(255,0,0\);font-weight:700/);
  assert.match(ansiToHtml('\x1b[48;2;1;2;3mx'), /background:rgb\(1,2,3\)/);
  assert.equal(decode(Buffer.from('\ufeffçay', 'utf16le'), { utf16: true }), 'çay');
  assert.equal(decode(Buffer.from('\ufeffçay', 'utf8'), { utf16: true }), 'çay');
  assert.throws(() => ansiToHtml('a\n'.repeat(800) + 'b'), /has 801 lines.*about 750 at scale=1/);
});

test('duplicates are seen through a link to a folder that has no picture yet', () => {
  const root = join(temp, 'dup');
  mkdirSync(join(root, '.git'), { recursive: true });
  mkdirSync(join(root, 'docs'));
  symlinkSync(join(root, 'docs'), join(root, 'alias'), 'junction');
  const file = join(root, 'R.md');
  const all = findShots('![x](docs/j.png "shot: url=a.html")\n![y](alias/j.png "shot: url=a.html")');
  assert.equal(duplicates([{ file, all }]).length, 1);
});
