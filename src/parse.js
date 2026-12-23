// Author: Minakus
// Find recipes in Markdown and the image each one belongs to.
import { maskCode } from './mask.js';
import { parseOptions } from './options.js';

const TAG_BODY = `(?:"[^"]*"|'[^']*'|[^'">])*`;
const ALT = String.raw`(?:[^\]\\\n]|\\.|\n(?![ \t]*\r?\n))*`;
const URL_PART = String.raw`<[^>\n]*>|(?:[^()\s]|\([^()\s]*\))+`;
const MD_IMAGE = String.raw`!\[${ALT}\]\(\s*(?:${URL_PART})(?:\s+(?:"[^"\n]*"|'[^'\n]*'))?\s*\)`;
// The same shape with its parts captured. Alt text may hold brackets that were blanked as code.
const MD_PARTS = new RegExp(String.raw`^!\[(${ALT})\]\(\s*(${URL_PART})(?:\s+(?:"([^"\n]*)"|'([^'\n]*)'))?`, 'd');
const IMAGE = new RegExp(
  `<picture\\b${TAG_BODY}>[\\s\\S]*?</picture>|<img\\b${TAG_BODY}>|${MD_IMAGE}`, 'gi');
const COMMENT = /^[ \t]*<!--[ \t]*shot(?=\s)([\s\S]*?)-->/gm; // code is already blanked
// Only blank space and wrappers such as <p align="center"> or a link may sit between.
const BETWEEN = /^(?:\s|<(?:p|div|a|h[1-6])\b[^>]*>|\[)*$/i;

export const decodeEntities = (text) =>
  text.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>').replace(/&amp;/g, '&');

const ATTRIBUTE = /\s([^\s"'=<>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;

export function attr(tag, name) {
  const match = [...tag.matchAll(ATTRIBUTE)].find((m) => m[1].toLowerCase() === name);
  return match ? decodeEntities(match[2] ?? match[3] ?? match[4] ?? '') : undefined;
}

const tagOf = (html, name) => new RegExp(`<${name}\\b${TAG_BODY}>`, 'i').exec(html)?.[0] ?? '';

function filePath(raw) {
  const path = raw.replace(/^<|>$/g, '');
  try { return decodeURIComponent(path); } catch { return path; }
}

function readImage(text, shape, start) {
  const image = { start, end: start + text.length, text, dark: null, recipe: null };
  if (text.startsWith('!')) {
    const [, altAt, urlAt, doubleAt, singleAt] = MD_PARTS.exec(shape).indices;
    const cut = (at) => (at ? text.slice(...at) : '');
    const title = cut(doubleAt ?? singleAt);
    if (/^shot:/.test(title)) image.recipe = title.slice(5);
    const keep = image.recipe === null && title ? title : undefined;
    return { ...image, title: keep, alt: cut(altAt).replace(/\\(.)/g, '$1'), light: filePath(decodeEntities(cut(urlAt))) };
  }
  const img = tagOf(text, 'img');
  const source = [...text.matchAll(new RegExp(`<source\\b${TAG_BODY}>`, 'gi'))]
    .find(([tag]) => /prefers-color-scheme:\s*dark/i.test(attr(tag, 'media') ?? ''));
  const srcset = source && attr(source[0], 'srcset');
  if (/,|\s\d/.test(srcset?.trim() ?? '')) image.unsupported = 'give the dark <source> one file, not a list';
  return {
    ...image,
    recipe: attr(tagOf(text, 'picture'), 'data-shot') ?? attr(img, 'data-shot') ?? null,
    alt: attr(img, 'alt') ?? '',
    light: filePath(attr(img, 'src') ?? ''),
    dark: srcset ? filePath(srcset.trim().split(/[\s,]+/)[0]) : null,
  };
}

// Something that was meant as a recipe but is not used must never pass in silence.
const LOST = [
  [/<!--\s*shot(?=[\s:]|-->)/gi, 'write the recipe as <!-- shot key=value --> on its own line, above the image'],
  [/\sdata-shot\s*=/gi, 'data-shot works on <img> and <picture> only'],
  [/(?:\]\(|\]:)(?:[^\n]|\n(?![ \t]*\r?\n))*?["'(]shot:(?=[^\n]*\b(?:url|term)=)/g, 'cannot read this image; use ![alt](file.png "shot: ...")'],
];

function findLost(masked, images, shots, lineOf) {
  const used = shots.map((shot) => [shot.image.start, shot.image.end]);
  const comments = [...masked.matchAll(COMMENT)].map((m) => m.index + m[0].indexOf('<!--'));
  for (const [pattern, message] of LOST) {
    for (const match of masked.matchAll(pattern)) {
      const at = match.index + match[0].length - 1;
      if (comments.includes(match.index) || used.some(([a, b]) => at >= a && at < b)) continue;
      throw new Error(`line ${lineOf(match.index)}: ${message}`);
    }
  }
}

export function findShots(markdown) {
  // \![..](..) is text, not an image.
  const masked = maskCode(markdown)
    .replace(/(?<!\\)(?:\\\\)*\\!\[[^\n]*?\)/g, (text) => ' '.repeat(text.length));
  const images = [...masked.matchAll(IMAGE)]
    .map((m) => readImage(markdown.slice(m.index, m.index + m[0].length), m[0], m.index));
  const lineOf = (index) => markdown.slice(0, index).split('\n').length;
  const shots = [];
  const claimed = new Set();
  const paren = /!\[[^\]\n]*\]\([^()\n]*\s\(shot:/.exec(masked);
  if (paren) throw new Error(`line ${lineOf(paren.index)}: write the shot title in quotes, not parentheses`);
  const add = (recipe, image, index, fromComment) => {
    const line = lineOf(index);
    if (image.unsupported) throw new Error(`line ${line}: ${image.unsupported}`);
    try {
      shots.push({ ...parseOptions(recipe), image, line, fromComment });
    } catch (error) {
      throw new Error(`line ${line}: ${error.message}`);
    }
    claimed.add(image);
  };
  for (const comment of masked.matchAll(COMMENT)) {
    const end = comment.index + comment[0].length;
    const image = images.find((item) => item.start >= end);
    if (!image || claimed.has(image) || !BETWEEN.test(masked.slice(end, image.start))) {
      throw new Error(`line ${lineOf(comment.index)}: no image right below this shot comment`);
    }
    const recipe = markdown.slice(comment.index, end).replace(/^\s*<!--[ \t]*shot|-->$/g, '');
    add(recipe.replace(/\s+/g, ' '), image, comment.index, true);
  }
  for (const image of images) {
    if (image.recipe === null) continue;
    if (claimed.has(image)) throw new Error(`line ${lineOf(image.start)}: two recipes for one image; keep one`);
    add(image.recipe, image, image.start, false);
  }
  findLost(masked, images, shots, lineOf);
  return shots.sort((a, b) => a.line - b.line);
}
