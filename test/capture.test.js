// Author: Minakus
// While a picture is taken, the browser may lay its own window out again. The page then shrinks to the
// window, and if that is smaller than the picture, the browser fills the rest by repeating it as tiles.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { candidates, findBrowser, launch } from '../src/browser.js';
import { capture } from '../src/capture.js';
import { compare } from '../src/compare.js';

let skip = false;
try { findBrowser(); } catch (error) { skip = process.env.CI ? false : error.message; }
const edge = candidates().find((path) => /edge/i.test(path) && existsSync(path));

const html = `<!doctype html><style>body{margin:0;height:2000px;background:linear-gradient(90deg,#fff,#06c)}
#low{position:absolute;top:900px;left:40px;width:860px;height:700px;background:linear-gradient(#c00,#fc0)}</style>
<div id="low"></div>`;
const SHOTS = {
  window: { width: 1000, height: 700, scale: 1 },
  'window, scale 2': { width: 500, height: 350, scale: 2 },
  'full page': { width: 800, height: 600, scale: 1, full: true },
  'element below the window': { width: 1000, height: 600, scale: 1, selector: '#low' },
  'element, scale 2': { width: 1000, height: 600, scale: 2, selector: '#low' },
  'smaller than any window': { width: 200, height: 150, scale: 1 },
};

test('a window laid out again during the capture does not change the picture', { skip, timeout: 120000 }, async () => {
  const { cdp, close } = await launch(findBrowser());
  // The same browser, but its window loses the height of one bar whenever a picture is being taken.
  let targetId;
  let moved = 0;
  const restless = { ...cdp, async send(method, ...rest) {
    const answer = cdp.send(method, ...rest);
    if (method === 'Page.captureScreenshot') {
      const { windowId, bounds } = await cdp.send('Browser.getWindowForTarget', { targetId });
      await cdp.send('Browser.setWindowBounds', { windowId, bounds: { height: bounds.height - 34 } });
      moved++;
    }
    const result = await answer;
    if (method === 'Target.createTarget') ({ targetId } = result);
    return result;
  } };
  try {
    for (const [name, options] of Object.entries(SHOTS)) {
      const shot = { steps: [], ...options };
      const { png: still } = await capture(cdp, shot, { html, scheme: 'light' });
      const { png } = await capture(restless, shot, { html, scheme: 'light' });
      assert.equal(compare(still, png).reason, 'identical', name);
    }
    assert.equal(moved, Object.keys(SHOTS).length);
  } finally {
    await close();
  }
});

// Seen 1.6 to 3.6 s after the start, on a PC with a Microsoft account.
test('Edge does not open its favourites bar', { skip: edge ? false : 'no Edge here', timeout: 60000 }, async (t) => {
  // A hang on a CI runner must say where, so log each stage. The calls share 50 s: a run that passed on Ubuntu
  // took 47 s, wherever they went, and close() needs up to 5 s of the 60.
  const started = Date.now();
  const stage = (name) => t.diagnostic(`${name} after ${Date.now() - started} ms`);
  const { cdp, close } = await launch(edge);
  const send = (method, params, sessionId) =>
    cdp.send(method, params, sessionId, Math.max(1, started + 50000 - Date.now()));
  try {
    stage('launched');
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const height = async () => (await send('Runtime.evaluate', { expression: 'innerHeight' }, sessionId)).result.value;
    const before = await height();
    stage('measured');
    await new Promise((done) => setTimeout(done, 5000));
    assert.equal(await height(), before);
  } finally {
    stage('closing');
    await close();
    stage('closed');
  }
});
