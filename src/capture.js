// Author: Minakus
// One screenshot = one fresh browser context, so shots cannot affect each other.
import * as page from './page-script.js';
import { MAX_AREA } from './png.js';

const MAX_PIXELS = 16384; // Chrome cannot paint larger images.
const FRAME = 200; // more than the title bar, toolbar and any other bar of a window take

export async function capture(cdp, shot, { url, html, scheme, timeout = 15000 }) {
  // Its own browser context: no cookies, storage or cache from another shot.
  const { browserContextId } = await cdp.send('Target.createBrowserContext', { disposeOnDetach: true });
  let listener;
  let dialog;
  try {
    const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank', browserContextId });
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
    const send = (method, params) => cdp.send(method, params, sessionId,
      method === 'Runtime.evaluate' ? timeout + 5000 : timeout + 45000);
    const run = async (fn, ...args) => {
      const expression = `(${fn})(...${JSON.stringify(args)})`;
      const { result, exceptionDetails } = await send('Runtime.evaluate',
        { expression, awaitPromise: true, returnByValue: true });
      if (exceptionDetails) {
        const text = exceptionDetails.exception?.description ?? exceptionDetails.text;
        throw new Error(text.split('\n')[0].replace(/^Error: /, ''));
      }
      return result.value;
    };
    await send('Emulation.setDeviceMetricsOverride',
      { width: shot.width, height: shot.height, deviceScaleFactor: shot.scale, mobile: false });
    await send('Emulation.setEmulatedMedia', { features: [
      { name: 'prefers-color-scheme', value: scheme },
      { name: 'prefers-reduced-motion', value: 'reduce' },
    ] });
    await send('Page.enable');
    await send('Network.enable');
    let status = 0;
    let loaded;
    const load = new Promise((done) => { loaded = done; });
    listener = (message) => {
      if (message.sessionId !== sessionId) return;
      if (message.method === 'Page.loadEventFired') loaded();
      // A dialog freezes the page. Close it, so that we can say what happened.
      if (message.method === 'Page.javascriptDialogOpening') {
        dialog = message.params;
        send('Page.handleJavaScriptDialog', { accept: false }).catch(() => {});
      }
      if (message.method === 'Network.responseReceived' && message.params.type === 'Document'
        && message.params.frameId === targetId) status = message.params.response.status;
    };
    cdp.listeners.add(listener);
    if (html !== undefined) {
      await send('Page.setDocumentContent', { frameId: targetId, html });
      await send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });
    } else {
      // Page.navigate itself only answers once the server does, so the clock starts before it.
      const open = async () => {
        const { errorText } = await send('Page.navigate', { url });
        if (errorText) throw new Error(`cannot open ${shot.url}: ${errorText}`);
        await load;
      };
      let timer;
      await Promise.race([open(), new Promise((_, fail) => {
        const late = new Error(`${shot.url} did not finish loading within ${timeout} ms`);
        timer = setTimeout(fail, timeout, late);
      })]).finally(() => clearTimeout(timer));
      // A screenshot of an error page must never pass as a fresh picture.
      if (status >= 400) throw new Error(`${shot.url} answered HTTP ${status}`);
    }
    await run(page.settle, timeout);
    for (const step of shot.steps) {
      if (step.ms !== undefined) await new Promise((done) => setTimeout(done, step.ms));
      else await run(page.waitFor, step.selector, timeout);
      if (step.kind === 'click') await run(page.click, step.selector);
      if (step.kind === 'type') {
        await run(page.focus, step.selector);
        await send('Input.insertText', { text: step.text });
      }
    }
    if (shot.selector) await run(page.waitFor, shot.selector, timeout);
    await run(page.settle, timeout);
    const clip = await run(page.measure, shot.selector ?? null, shot.full);
    const fits = (scale) => Math.max(clip.width, clip.height) * scale <= MAX_PIXELS
      && clip.width * clip.height * scale ** 2 <= MAX_AREA;
    if (!fits(shot.scale)) {
      throw new Error(`the picture would be ${clip.width * shot.scale}x${clip.height * shot.scale}, larger than `
        + `${MAX_PIXELS}px a side or ${MAX_AREA / 1e6} million pixels; ${fits(1) ? 'lower scale or ' : ''}`
        + (shot.term ? 'shorten the text' : 'pick a smaller element with selector='));
    }
    // The browser may lay its window out again while it draws, for example to show a bar. The page then shrinks
    // to the window, and a page smaller than the picture is repeated as tiles. So make the window larger.
    const { windowId } = await cdp.send('Browser.getWindowForTarget', { targetId });
    await cdp.send('Browser.setWindowBounds', { windowId,
      bounds: { width: clip.width * shot.scale + FRAME, height: clip.height * shot.scale + FRAME } });
    const { data } = await send('Page.captureScreenshot',
      { format: 'png', captureBeyondViewport: true, clip: { ...clip, scale: 1 } });
    if (dialog) throw new Error('dialog');
    return { png: Buffer.from(data, 'base64'), width: clip.width };
  } catch (error) {
    if (!dialog) throw error;
    throw new Error(`the page opened a ${dialog.type}() dialog ("${dialog.message.slice(0, 80)}"); `
      + 'shotnote cannot answer dialogs, so give the page a state without one');
  } finally {
    cdp.listeners.delete(listener);
    await cdp.send('Target.disposeBrowserContext', { browserContextId }).catch(() => {});
  }
}
