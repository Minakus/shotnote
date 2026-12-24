// Author: Minakus
// Real browser, local synthetic pages, a folder with a space and non-ASCII letters.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { findBrowser } from '../src/browser.js';
import { decodePng } from '../src/png.js';

const cli = fileURLToPath(new URL('../bin/shotnote.js', import.meta.url));
let skip = false;
try { findBrowser(); } catch (error) { skip = process.env.CI ? false : error.message; }

const base = mkdtempSync(join(tmpdir(), 'shotnote e2e '));
const dir = join(base, 'my project ü');
mkdirSync(dir);
after(() => rmSync(base, { recursive: true, force: true, maxRetries: 5 }));

const file = (name, text) => writeFileSync(join(dir, name), text);
const run = (args, env = {}) => new Promise((done) => {
  execFile(process.execPath, [cli, ...args], { cwd: dir, env: { ...process.env, ...env } },
    (error, stdout, stderr) => done({ code: error?.code ?? 0, out: stdout + stderr }));
});
const size = (name) => {
  const { width, height } = decodePng(readFileSync(join(dir, name)));
  return `${width}x${height}`;
};

const page = `<!doctype html><meta charset="utf-8"><style>
body{margin:0;background:#fff}
@media (prefers-color-scheme: dark){body{background:#000}}
#box{width:100px;height:50px;background:#c00}
#box.wide{width:200px}
input{width:40px}
</style><div id="box"></div><input id="q">
<script>
box.onclick = () => box.classList.add('wide');
q.oninput = () => { box.style.height = q.value.length * 10 + 'px'; };
</script>`;

describe('end to end', { skip, timeout: 120000 }, () => {
  test('take, check, change, check again', async () => {
    file('page.html', page);
    file('README.md', '<!-- shot url=page.html selector="#box" dark -->\n![box](shots/bőx.png)\n');
    assert.equal((await run([])).code, 0);
    assert.equal(size('shots/bőx.png'), '200x100');
    const light = decodePng(readFileSync(join(dir, 'shots/bőx.png')));
    assert.deepEqual([...light.data.subarray(0, 3)], [204, 0, 0]);
    assert.ok(existsSync(join(dir, 'shots/bőx-dark.png')));
    assert.equal((await run(['--check'])).code, 0);

    file('page.html', page.replace('#c00', '#00c'));
    const stale = await run(['--check']);
    assert.equal(stale.code, 1);
    assert.match(stale.out, /stale +shots\/bőx\.png/);
    assert.equal(decodePng(readFileSync(join(dir, 'shots/bőx.png'))).data[0], 204, '--check must not write');
  });

  test('click, type, full page and terminal output', async () => {
    file('page.html', page);
    file('out.txt', '$ tide --today\n\x1b[32mhigh\x1b[0m 05:12\n');
    file('steps.md', [
      '<!-- shot url=page.html?x=1 selector=#box click=#box type="#q=abcdefg" scale=1 -->', '![](a.png)',
      '<!-- shot url=page.html full width=300 height=100 scale=1 -->', '![](b.png)',
      '<!-- shot term=out.txt title="tide" -->', '![](c.png)',
    ].join('\n'));
    const result = await run(['steps.md']);
    assert.equal(result.code, 0, result.out);
    assert.equal(size('a.png'), '200x70');
    assert.match(size('b.png'), /^300x1\d\d$/);
    const terminal = decodePng(readFileSync(join(dir, 'c.png')));
    assert.ok(terminal.width >= 840);
    assert.equal(terminal.data[3], 0, 'corners of the window are transparent');
  });

  test('failures are loud and write nothing', async () => {
    file('secret.html', '<p>x</p>');
    file('bad.md', [
      '<!-- shot url=missing.html -->', '![](m.png)',
      '<!-- shot url=page.html selector=.nope -->', '![](n.png)',
      '<!-- shot url=../outside.html -->', '![](o.png)',
      '<!-- shot url=page.html -->', '![](https://example.com/p.png)',
    ].join('\n'));
    const result = await run(['bad.md', '--timeout', '1500']);
    assert.equal(result.code, 2);
    assert.match(result.out, /HTTP 404/);
    assert.match(result.out, /no element matches: \.nope/);
    assert.match(result.out, /outside the project/);
    assert.match(result.out, /relative path/);
    for (const name of ['m.png', 'n.png', 'o.png']) assert.equal(existsSync(join(dir, name)), false);
  });

  test('--timeout counts from the first request, whatever the server leaves hanging', async () => {
    const server = createServer((request, response) => {
      if (request.url === '/body') response.writeHead(200, { 'content-type': 'text/html' }).write('<p>half');
      if (request.url === '/style') response.end('<!doctype html><link rel="stylesheet" href="/silent"><p>x');
      if (request.url === '/frame') response.end('<!doctype html><iframe src="/silent"></iframe>');
      if (request.url === '/moved') response.writeHead(302, { location: '/silent' }).end();
    });
    await new Promise((done) => server.listen(0, '127.0.0.1', done));
    try {
      const paths = ['silent', 'body', 'style', 'frame', 'moved'];
      file('hang.md', paths.map((path) =>
        `<!-- shot url=http://127.0.0.1:${server.address().port}/${path} -->\n![](${path}.png)\n`).join('\n'));
      const start = Date.now();
      const { code, out } = await run(['hang.md', '--timeout', '1000']);
      assert.equal(code, 2);
      for (const path of paths) assert.match(out, new RegExp(`${path}\\.png .*/${path} did not finish loading within 1000 ms`));
      assert.ok(Date.now() - start < 25000, `took ${Date.now() - start} ms`);
    } finally {
      server.closeAllConnections();
      server.close();
    }
  });

  test('long terminal text: fits, or says what to do', async () => {
    file('long.txt', 'line\n'.repeat(500));
    file('most.txt', 'line\n'.repeat(750));
    file('long.md', ['long.txt scale=1', 'long.txt', 'most.txt scale=1']
      .map((recipe, i) => `<!-- shot term=${recipe} -->\n![](long${i}.png)\n`).join('\n'));
    const { out } = await run(['long.md']);
    assert.match(out, /wrote +long0\.png/);
    assert.match(out, /error +long1\.png .*lower scale or shorten the text/);
    assert.match(out, /wrote +long2\.png/);
  });

  test('a local page cannot read files through file://', async () => {
    writeFileSync(join(base, 'private.html'), '<body style="background:#0f0">');
    const target = new URL(`file:///${join(base, 'private.html').replace(/\\/g, '/').replace(/^\//, '')}`);
    file('spy.html', `<body style="margin:0;background:#fff"><iframe src="${target.href}" style="border:0;width:100px;height:100px"></iframe>`);
    file('spy.md', '<!-- shot url=spy.html width=100 height=100 scale=1 -->\n![](spy.png)\n');
    assert.equal((await run(['spy.md'])).code, 0);
    const { data } = decodePng(readFileSync(join(dir, 'spy.png')));
    const middle = (50 * 100 + 50) * 4;
    assert.notDeepEqual([...data.subarray(middle, middle + 3)], [0, 255, 0]);
  });
});

test('no browser, no recipes, no file: clear messages', async () => {
  file('one.md', '<!-- shot url=page.html -->\n![](x.png)\n');
  const none = await run(['one.md'], { SHOTNOTE_BROWSER: join(dir, 'nothing') });
  assert.equal(none.code, 2);
  assert.match(none.out, /browser not found/);
  file('empty.md', '');
  const empty = await run(['empty.md', '--check']);
  assert.equal(empty.code, 2);
  assert.match(empty.out, /no shot recipes/);
  assert.match((await run(['gone.md'])).out, /file not found/);
  assert.match((await run(['one.md', '--dry-run'])).out, /page\.html -> x\.png/);
  assert.match((await run(['--tolerance', 'abc'])).out, /--tolerance must be a number/);
});
