// Author: Minakus
// Functions that run inside the page. Each one is sent as source text, so it must be self-contained.

export async function waitFor(selector, timeout) {
  const end = Date.now() + timeout;
  for (;;) {
    const element = document.querySelector(selector);
    const box = element?.getBoundingClientRect();
    if (box && box.width > 0 && box.height > 0) return;
    if (Date.now() > end) {
      throw new Error(`${element ? 'element stays invisible' : 'no element matches'}: ${selector}`);
    }
    await new Promise((done) => setTimeout(done, 50));
  }
}

export async function click(selector) {
  const element = document.querySelector(selector);
  element.scrollIntoView({ block: 'center', inline: 'center' });
  element.click(); // shortcut: no pointer events; send real mouse input if a page needs them
}

export async function focus(selector) {
  document.querySelector(selector).focus();
}

// Wait until the page looks finished, and freeze whatever still moves.
export async function settle(timeout) {
  const style = document.createElement('style');
  style.textContent = '*,*::before,*::after{transition:none!important;caret-color:transparent!important;'
    + 'scroll-behavior:auto!important}';
  document.documentElement.append(style);
  const images = [...document.images];
  for (const image of images) image.loading = 'eager';
  const ready = Promise.all([
    document.fonts.ready,
    ...images.map((image) => image.complete || new Promise((done) => {
      image.addEventListener('load', done);
      image.addEventListener('error', done);
    })),
  ]);
  let timer;
  await Promise.race([ready, new Promise((_, fail) => {
    timer = setTimeout(() => fail(new Error('images or fonts are still loading')), timeout);
  })]);
  clearTimeout(timer);
  for (const animation of document.getAnimations()) {
    // A finite animation jumps to its end; an endless one goes back to the start.
    try { animation.finish(); } catch { animation.cancel(); }
  }
  await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
}

// The area to capture, in CSS pixels from the top left of the document.
export function measure(selector, full) {
  if (selector) {
    const box = document.querySelector(selector).getBoundingClientRect();
    const x = Math.floor(box.left + scrollX);
    const y = Math.floor(box.top + scrollY);
    return { x, y, width: Math.ceil(box.right + scrollX) - x, height: Math.ceil(box.bottom + scrollY) - y };
  }
  if (!full) return { x: scrollX, y: scrollY, width: innerWidth, height: innerHeight };
  const page = document.scrollingElement;
  return { x: 0, y: 0, width: page.scrollWidth, height: page.scrollHeight };
}
