// Author: Minakus
// The user's files and the reader's trust: what must never happen.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import {
  appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { findBrowser } from '../src/browser.js';

const cli = fileURLToPath(new URL('../bin/shotnote.js', import.meta.url));
let skip = false;
try { findBrowser(); } catch (error) { skip = process.env.CI ? false : error.message; }

const dir = mkdtempSync(join(tmpdir(), 'shotnote safety '));
after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
const file = (name, text) => writeFileSync(join(dir, name), text);
const read = (name) => readFileSync(join(dir, name));
const run = (...args) => new Promise((done) => {
  execFile(process.execPath, [cli, ...args], { cwd: dir },
    (error, stdout, stderr) => done({ code: error?.code ?? 0, out: stdout + stderr }));
});
const page = '<!doctype html><meta charset="utf-8"><body style="margin:0"><div id="a" style="width:40px;height:30px;background:#c00">';

describe('safety', { skip, timeout: 180000 }, () => {
  test('a README that is not UTF-8 is left byte for byte', async () => {
    file('page.html', page);
    for (const bytes of [
      Buffer.from('# Ba\xfel\xfdk\n\n<!-- shot url=page.html dark -->\n![a](l.png)\n', 'latin1'),
      Buffer.from('\ufeff<!-- shot url=page.html dark -->\n![a](l.png)\n', 'utf16le'),
    ]) {
      file('l.md', bytes);
      const result = await run('l.md');
      assert.equal(result.code, 2, result.out);
      assert.match(result.out, /not UTF-8/);
      assert.deepEqual(read('l.md'), bytes);
    }
    file('term.txt', Buffer.from('caf\xe9\n', 'latin1'));
    file('t.md', '<!-- shot term=term.txt -->\n![a](t.png)\n');
    assert.match((await run('t.md')).out, /not UTF-8/);
  });

  test('a UTF-8 byte order mark survives the rewrite', async () => {
    file('bom.md', '\ufeff# t\n\n<!-- shot url=page.html dark -->\n![a](bom.png)\n');
    assert.equal((await run('bom.md')).code, 0);
    assert.deepEqual([...read('bom.md').subarray(0, 3)], [0xef, 0xbb, 0xbf]);
    assert.ok(read('bom.md').includes('<picture>'));
  });

  test('text typed while shotnote runs is kept', async () => {
    file('race.md', '<!-- shot url=page.html dark wait=2500 -->\n![a](race.png)\n');
    const running = run('race.md');
    await new Promise((done) => setTimeout(done, 1500));
    appendFileSync(join(dir, 'race.md'), '\nMy new paragraph\n');
    const result = await running;
    assert.equal(result.code, 2, result.out);
    assert.match(result.out, /changed while/);
    assert.match(read('race.md').toString(), /My new paragraph/);
    assert.deepEqual(readdirSync(dir).filter((name) => name.includes('.tmp')), []);
  });

  test('every shot starts with a clean browser', async () => {
    file('store.html', `${page}<button id="b">b</button><script>
      const paint = () => { a.style.background = localStorage.open || document.cookie.includes('open') ? '#00f' : '#c00'; };
      b.onclick = () => { localStorage.open = '1'; document.cookie = 'open=1'; paint(); }; paint();</script>`);
    file('store.md', [
      '<!-- shot url=store.html selector=#a click=#b -->', '![](s1.png)',
      '<!-- shot url=store.html selector=#a -->', '![](s2.png)',
      '<!-- shot url=store.html selector=#a dark -->', '![](s3.png)',
    ].join('\n'));
    assert.equal((await run('store.md')).code, 0);
    assert.notDeepEqual(read('s1.png'), read('s2.png'));
    assert.deepEqual(read('s3.png'), read('s2.png'));
    assert.equal((await run('store.md', '--check', '--only', 's2')).code, 0);
    assert.equal((await run('store.md', '--check')).code, 0);
  });

  test('term= refuses dot files and folders', async () => {
    mkdirSync(join(dir, '.hid'), { recursive: true });
    file('.hid/x.txt', 'SECRET=1');
    file('.env', 'SECRET=1');
    for (const term of ['.hid/x.txt', './.env', 'sub/../.env']) {
      file('h.md', `<!-- shot term=${term} -->\n![a](h.png)\n`);
      const result = await run('h.md');
      assert.equal(result.code, 2, `${term}: ${result.out}`);
      assert.match(result.out, /dot files/);
      assert.equal(existsSync(join(dir, 'h.png')), false);
    }
  });

  test('long terminal text: fits, or says what to do', async () => {
    file('long.txt', 'line\n'.repeat(500));
    file('most.txt', 'line\n'.repeat(750));
    file('long.md', ['long.txt scale=1', 'long.txt', 'most.txt scale=1']
      .map((recipe, i) => `<!-- shot term=${recipe} -->\n![](long${i}.png)\n`).join('\n'));
    const { out } = await run('long.md');
    assert.match(out, /wrote +long0\.png/);
    assert.match(out, /error +long1\.png .*lower scale or shorten the text/);
    assert.match(out, /wrote +long2\.png/);
  });

  test('a picture too large to check is not written', async () => {
    file('big.html', '<body style="margin:0"><div style="width:1900px;height:4000px"></div>');
    file('big.md', '<!-- shot url=big.html full width=1900 scale=4 -->\n![](big.png)\n');
    const result = await run('big.md');
    assert.equal(result.code, 2, result.out);
    assert.match(result.out, /larger than/);
    assert.equal(existsSync(join(dir, 'big.png')), false);
  });

  test('two recipes for one picture are an error that names both', async () => {
    file('dup.md', '<!-- shot url=page.html -->\n![](d.png)\n\n<!-- shot url=page.html selector=#a -->\n![](./D.png)\n');
    file('other.md', '<!-- shot url=page.html dark -->\n![](e.png)\n\n![](e-dark.png "shot: url=page.html")\n');
    for (const [name, lines] of [['dup.md', /dup\.md:1.*dup\.md:4/], ['other.md', /other\.md:1.*other\.md:4/]]) {
      for (const extra of [[], ['--check'], ['--dry-run']]) {
        const result = await run(name, ...extra);
        if (name === 'dup.md' && process.platform === 'linux') continue; // d.png and D.png differ there
        assert.equal(result.code, 2, result.out);
        assert.match(result.out, lines);
      }
    }
    assert.equal(existsSync(join(dir, 'e.png')), false);
  });

  test('a dialog is named, quickly', async () => {
    file('al.html', `${page}<script>alert('hello')</script>`);
    file('cf.html', `${page}<button id="b" onclick="confirm('sure?')">b</button>`);
    file('pr.html', `${page}<script>setInterval(() => prompt('again'), 10)</script>`);
    file('dialog.md', [
      '<!-- shot url=al.html selector=#a -->', '![](al.png)',
      '<!-- shot url=cf.html selector=#a click=#b -->', '![](cf.png)',
      '<!-- shot url=pr.html selector=#a -->', '![](pr.png)',
      '<!-- shot url=page.html selector=#a -->', '![](fine.png)',
    ].join('\n'));
    const started = Date.now();
    const result = await run('dialog.md', '--timeout', '3000');
    assert.equal(result.code, 2);
    for (const kind of ['alert', 'confirm', 'prompt']) assert.match(result.out, new RegExp(`${kind}\\(\\) dialog`));
    assert.ok(existsSync(join(dir, 'fine.png')));
    assert.ok(Date.now() - started < 30000, result.out);
  });
});
