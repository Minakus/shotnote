// Author: Minakus
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseOptions } from '../src/options.js';
import { findShots } from '../src/parse.js';
import { picture, splice } from '../src/rewrite.js';

test('options: quotes, flags, ordered steps', () => {
  const shot = parseOptions(`url=a.html selector='[data-x="1 2"]' dark width=900 `
    + `click=#open type="input[name=q]=a=b" wait=200`);
  assert.equal(shot.selector, '[data-x="1 2"]');
  assert.equal(shot.dark, true);
  assert.equal(shot.width, 900);
  assert.deepEqual(shot.steps, [
    { kind: 'click', selector: '#open' },
    { kind: 'type', selector: 'input[name=q]', text: 'a=b' },
    { kind: 'wait', ms: 200 },
  ]);
});

test('options: mistakes are reported, not ignored', () => {
  assert.throws(() => parseOptions('url=a.html widht=9'), /unknown option: widht/);
  assert.throws(() => parseOptions('url=a.html width=9'), /width must be/);
  assert.throws(() => parseOptions('selector=.a'), /url=\.\.\. or term=/);
  assert.throws(() => parseOptions('url=a.html term=b.txt'), /not both/);
  assert.throws(() => parseOptions('url=a.html selector="open'), /cannot read|selector/);
});

test('recipe in a comment, a title and a data attribute', () => {
  const shots = findShots([
    '<!-- shot url=a.html -->', '![A](img/a.png)', '',
    '![B](<my shots/bé.png> "shot: url=b.html")', '',
    '<img src="c%20d.png" data-shot="url=c.html selector=\'.x\'" alt="C">',
  ].join('\n'));
  assert.deepEqual(shots.map((s) => [s.url, s.image.light, s.line]),
    [['a.html', 'img/a.png', 1], ['b.html', 'my shots/bé.png', 4], ['c.html', 'c d.png', 6]]);
});

test('a byte order mark does not hide the first recipe', () => {
  assert.equal(findShots('\uFEFF<!-- shot url=a.html -->\n![A](a.png)').length, 1);
});

test('examples inside code are left alone', () => {
  const markdown = [
    '```md', '<!-- shot url=a.html -->', '![A](a.png)', '```',
    '````', '```', '![A](a.png "shot: url=a.html")', '````',
    'Write `![A](a.png "shot: url=a.html")` like that.',
    '',
    '    <!-- shot url=a.html -->',
  ].join('\n');
  assert.deepEqual(findShots(markdown), []);
});

test('a comment without an image is an error with its line', () => {
  assert.throws(() => findShots('x\n<!-- shot url=a.html -->\n\nSome text.\n![A](a.png)'), /line 2: no image/);
  assert.throws(() => findShots('<!-- shot url=a.html -->\n<!-- shot url=b.html -->\n![A](a.png)'), /no image|line/);
});

test('wrappers and multi-line recipes are fine', () => {
  const [shot] = findShots('<!-- shot url=a.html\n     width=500 -->\n<p align="center">\n  <img src="a.png">\n</p>');
  assert.equal(shot.width, 500);
  assert.equal(shot.image.light, 'a.png');
});

test('dark: rewritten once, then stable, CRLF kept', () => {
  const markdown = '<!-- shot url=a.html dark -->\r\n![Say "hi"](my%20shots/a.png)\r\n\r\nText\r\n';
  const [shot] = findShots(markdown);
  const next = splice(markdown, [{ ...shot.image, text: picture(shot, 300, markdown) }]);
  assert.match(next, /srcset="my%20shots\/a-dark\.png">\r\n  <img alt="Say &quot;hi&quot;" src="my%20shots\/a\.png" width="300">\r\n<\/picture>\r\n\r\nText/);
  assert.doesNotMatch(next, /[^\r]\n/);
  const [again] = findShots(next);
  assert.equal(again.image.light, 'my shots/a.png');
  assert.equal(again.image.dark, 'my shots/a-dark.png');
});

test('a recipe in the title moves to data-shot, inside a link stays on one line', () => {
  const markdown = `[![A](a.png "shot: url=a.html selector='.b' dark")](https://example.com)`;
  const [shot] = findShots(markdown);
  const next = splice(markdown, [{ ...shot.image, text: picture(shot, 10, markdown) }]);
  assert.equal(next.includes('\n'), false);
  const [again] = findShots(next);
  assert.equal(again.selector, '.b');
  assert.equal(again.image.dark, 'a-dark.png');
});

test('quoted attribute text cannot pose as the image path', () => {
  const [shot] = findShots(`<img alt="Example src='old.png'" src="new.png" data-shot="url=a.html">`);
  assert.equal(shot.image.light, 'new.png');
});

test('a fence inside indented code does not hide later recipes', () => {
  const markdown = 'x\n\n    ```\n\n<!-- shot url=a.html -->\n![A](a.png)';
  assert.equal(findShots(markdown).length, 1);
  assert.equal(findShots('- item\n\n    ```\n    ![A](a.png "shot: url=a.html")\n    ```').length, 0);
});

test('forms that cannot be handled are errors, not silence', () => {
  assert.throws(() => findShots('![B](b.png (shot: url=b.html))'), /quotes/);
  assert.throws(() => findShots('<!-- shot url=a.html -->\n<picture><source media="(prefers-color-scheme: dark)" '
    + 'srcset="d.png 1x, d2.png 2x"><img src="a.png"></picture>'), /one file/);
});

test('adding dark mode keeps existing sources and attributes', () => {
  const rewrite = (markdown) => {
    const [shot] = findShots(markdown);
    return splice(markdown, [{ ...shot.image, text: picture(shot, 300, markdown) }]);
  };
  const wide = '<source media="(min-width: 900px)" srcset="wide.png">';
  const next = rewrite(`<!-- shot url=a.html dark -->\n<picture>\n  ${wide}\n  <img src="a.png" height="9">\n</picture>`);
  assert.ok(next.includes(wide) && next.includes('height="9"') && next.includes('a-dark.png'));
  assert.match(rewrite('<!-- shot url=a.html dark -->\n<img src="a.png" loading="lazy">'),
    /<img width="300" src="a\.png" loading="lazy">/);
  assert.match(rewrite('<!-- shot url=a.html dark -->\n![A](a.png "Tides")'), /title="Tides"/);
});

test('what is written can be read back, odd names included', () => {
  for (const name of ['v1,2.png', 'a&amp;b.png', "it's (1).png", 'ü #1.png']) {
    const markdown = `![a](<${name.replace('#', '%23')}> "shot: url=a.html dark")`;
    const [shot] = findShots(markdown);
    const [again] = findShots(splice(markdown, [{ ...shot.image, text: picture(shot, 10, markdown) }]));
    assert.equal(again.image.light, shot.image.light, name);
    assert.equal(again.image.dark, shot.image.light.replace('.png', '-dark.png'), name);
  }
  assert.equal(findShots('![a](a&amp;b.png "shot: url=a.html")')[0].image.light, 'a&b.png');
});
