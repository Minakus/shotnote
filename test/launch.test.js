// Author: Minakus
// Starting and closing a browser that misbehaves. A small Node program plays the browser, so this needs none.
import assert from 'node:assert/strict';
import childProcess, { spawnSync } from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { test } from 'node:test';
import { launch } from '../src/browser.js';

const HELPER = 20000; // ms that the helper outlives the browser, with the browser's stderr still open
const SOON = 10000; // well under HELPER, and enough for a slow runner

function browser(helperTime) {
  const { spawn } = require('node:child_process');
  const { createHash } = require('node:crypto');
  const mode = process.argv[1];
  if (mode !== 'hangs') {
    // The last words come a little after the end, as when a start script passes stderr through another program.
    const helper = spawn(process.execPath, ['-e', `console.log('up'); setTimeout(console.error, 100, 'last words');
      setTimeout(() => {}, ${helperTime})`], { detached: true, stdio: ['ignore', 'pipe', 'inherit'] });
    if (mode === 'dies') {
      helper.stdout.on('data', () => process.exit(7));
      return;
    }
  }
  // Accept the DevTools connection and answer nothing. 'closes' ends at the first message, which is Browser.close.
  const server = require('node:http').createServer().on('upgrade', (request, socket) => {
    const key = `${request.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`;
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n'
      + `Sec-WebSocket-Accept: ${createHash('sha1').update(key).digest('base64')}\r\n\r\n`);
    socket.on('error', () => {}).on('data', () => { if (mode === 'closes') process.exit(0); });
  });
  server.listen(0, '127.0.0.1', () => console.error(`DevTools listening on ws://127.0.0.1:${server.address().port}/`));
  setTimeout(process.exit, 40000); // never outlive a failed test for long
}

// launch() gets the mode as its path. Windows cannot start a script as a program, so start Node with the script.
const { spawn } = childProcess;
childProcess.spawn = (mode, args, options) =>
  spawn(process.execPath, ['-e', `(${browser})(${HELPER})`, mode], options);
syncBuiltinESMExports();

const soon = async (work) => {
  const started = Date.now();
  await work();
  assert.ok(Date.now() - started < SOON, `took ${Date.now() - started} ms`);
};

test('a browser that ends at once is reported with its code and last words, whoever holds stderr', () => soon(() =>
  assert.rejects(launch('dies'), /could not start dies: it exited with code 7\n[^]*last words\n$/)));

test('close() does not wait for a helper that holds stderr', () => soon(async () => {
  await (await launch('closes')).close();
}));

test('a browser that stops answering is ended, and the first error stays', () => soon(() =>
  assert.rejects(async () => {
    const { cdp, close } = await launch('hangs');
    try {
      await cdp.send('Target.createTarget', {}, undefined, 200);
    } finally {
      await close();
    }
  }, /^Error: Target\.createTarget: no answer after 200 ms$/)));

// A folder cannot be started: 'error' comes and 'exit' never does. A timer left running would keep node alive.
test('a browser that cannot be started does not keep the command waiting', () => {
  const url = new URL('../src/browser.js', import.meta.url);
  const code = `import(${JSON.stringify(String(url))}).then((m) => m.launch(process.cwd())).catch((e) => console.log(e.message))`;
  const run = spawnSync(process.execPath, ['-e', code], { encoding: 'utf8', timeout: SOON });
  assert.equal(run.error, undefined, 'node was still running');
  assert.match(run.stdout, /could not start/);
});
