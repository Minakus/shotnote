// Author: Minakus
// Code stays code, and a recipe is never dropped without a word.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findShots } from '../src/parse.js';

const R = '![C](x.png "shot: url=a.html dark")';
const C = '<!-- shot url=a.html -->';
const lines = (...parts) => parts.join('\n');

test('examples in any kind of code block are left alone', () => {
  const examples = {
    'indented block': lines('Text:', '', `    ${R}`),
    'indented at the start': `    ${R}`,
    'indented after a heading': lines('# H', `    ${R}`),
    'indented comment form': lines('', `    ${C}`, '    ![A](a.png)'),
    'indented img': lines('', '    <img src="a.png" data-shot="url=a.html">'),
    'tab indented': lines('', `\t${R}`),
    'fence in a quote': lines('> ```markdown', `> ${R}`, '> ```'),
    'fence in two quotes': lines('> > ~~~', `> > ${C}`, '> > ![A](a.png)', '> > ~~~'),
    'indented block in a quote': lines('>', `>     ${R}`),
    'fence on a list item': lines('- ```markdown', `  ${R}`, '  ```'),
    'fence on a numbered item': lines('1. ```', `   ${C}`, '   ![A](a.png)', '   ```'),
    'fence inside a list': lines('- item', '', '      ```', `      ${R}`, '      ```'),
    'indented block in a list': lines('- item', '', `      ${R}`),
    'quote in a list': lines('- > ```', `  > ${R}`, '  > ```'),
    'nested fences': lines('````md', '```', R, '```', '````'),
    'tildes around backticks': lines('~~~', '```', R, '~~~'),
    'unclosed fence': lines('```', R),
    'pre block': lines('<pre>', R, '</pre>'),
    'code span over two lines': lines(`Write \`${C}`, `${R}\` like this.`),
    'escaped image': `\\${R}`,
    'commented out': lines('<!--', R, '-->'),
  };
  for (const [name, markdown] of Object.entries(examples)) {
    assert.deepEqual(findShots(markdown), [], name);
  }
});

test('what is not code still runs', () => {
  const live = {
    'after a list': lines('- item', '', 'text', '', R),
    'in a list item': lines('- item', '', `    ${C}`, '    ![A](a.png)'),
    'deep in a nested list': lines('1. one', '   - two', '', `     ${C}`, '     ![A](a.png)'),
    'image in a quote': `> ${R}`,
    'after a quoted fence that the quote ends': lines('> ```', '> x', '', R),
    'indented inside html': lines('<p align="center">', '    <img src="a.png" data-shot="url=a.html">', '</p>'),
    'continuation line': lines('Some text', `    ${R}`),
    'stray backtick before': lines('A ` tick.', '', R),
  };
  for (const [name, markdown] of Object.entries(live)) assert.equal(findShots(markdown).length, 1, name);
});

test('a recipe that cannot be used is an error with its line', () => {
  const image = '![A](a.png)';
  const lost = {
    'comment in a quote': lines(`> ${C}`, `> ${image}`),
    'comment after text': `Text before ${C} ${image}`,
    'comment on a list marker': lines(`- ${C}`, `  ${image}`),
    'colon after shot': lines('<!-- shot: url=a.html -->', image),
    'capital': lines('<!-- Shot url=a.html -->', image),
    'data-shot on a link': '<a data-shot="url=a.html" href="x">x</a>',
    'reference style': lines('![A][r]', '', '[r]: a.png "shot: url=a.html"'),
    'alt with brackets': '![a [b]](a.png "shot: url=a.html")',
    'comment and title on one image': lines(C, R),
  };
  for (const [name, markdown] of Object.entries(lost)) {
    assert.throws(() => findShots(`ok\n\n${markdown}`), /line \d+: /, name);
  }
});
