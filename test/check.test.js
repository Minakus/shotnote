// Author: Minakus
// --check must never say "ok" about a picture that a plain run would replace.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { findBrowser } from '../src/browser.js';
import { decodePng } from '../src/png.js';

const path = (relative) => fileURLToPath(new URL(relative, import.meta.url));
let skip = false;
try { findBrowser(); } catch (error) { skip = process.env.CI ? false : error.message; }

const dir = mkdtempSync(join(tmpdir(), 'shotnote check '));
after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
const file = (name, text) => writeFileSync(join(dir, name), text);
const run = (...args) => new Promise((done) => {
  execFile(process.execPath, [path('../bin/shotnote.js'), ...args], { cwd: dir },
    (error, stdout, stderr) => done({ code: error?.code ?? 0, out: stdout + stderr }));
});
const demo = readFileSync(path('../examples/demo.html'), 'utf8');
const text = '<!doctype html><meta charset="utf-8"><body style="background:#ffffff">'
  + '<p style="font:14px Arial">Total: 1,284.50 items shipped today</p>';

// [name, page, old, new]: one small change each, on a window of the default size.
const CHANGES = [
  ['accent', demo, '--accent: #0f6f7f', '--accent: #1f7f8f'],
  ['digit', text, '1,284.50', '1,234.50'],
  ['comma', text, '1,284.50', '1.284.50'],
  ['letter', text, 'items', 'ltems'],
  ['shade', text, '#ffffff', '#e0e0e0'],
  ['faint', text, '#ffffff', '#fefefe'],
];

describe('--check', { skip, timeout: 180000 }, () => {
  test('small changes are stale, and loosening it is a choice that shows', async () => {
    file('README.md', CHANGES.map(([name]) => `<!-- shot url=${name}.html -->\n![](${name}.png)\n`).join('\n'));
    for (const [name, page] of CHANGES) file(`${name}.html`, page);
    assert.equal((await run()).code, 0);
    const fresh = await run('--check');
    assert.equal(fresh.code, 0, fresh.out);
    assert.match(fresh.out, /ok +digit\.png\n/);

    for (const [name, page, before, now] of CHANGES) {
      assert.ok(page.includes(before));
      file(`${name}.html`, page.replace(before, now));
    }
    const stale = await run('--check');
    assert.equal(stale.code, 1);
    for (const [name] of CHANGES) assert.match(stale.out, new RegExp(`stale +${name}\\.png  [1-9]\\d* pixels changed`));

    const loose = await run('--check', '--threshold', '32', '--tolerance', '0.002');
    assert.match(loose.out, /ok +digit\.png  differs, but within --threshold and --tolerance/);

    // The two flags belong to --check: a plain run replaces, and counts, every difference.
    const retake = await run('--threshold', '32', '--tolerance', '0.002');
    for (const [name] of CHANGES) assert.match(retake.out, new RegExp(`wrote +${name}\\.png  [1-9]\\d* pixels changed`));
    assert.equal((await run('--check')).code, 0);
  });

  test('the example page fits a phone', async () => {
    file('demo.html', demo);
    file('phone.md', [320, 375].map((width) =>
      `<!-- shot url=demo.html full width=${width} height=300 scale=1 -->\n![](p${width}.png)\n`).join('\n'));
    assert.equal((await run('phone.md')).code, 0);
    for (const width of [320, 375]) {
      assert.equal(decodePng(readFileSync(join(dir, `p${width}.png`))).width, width);
    }
  });
});
