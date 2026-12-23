// Author: Minakus
// Find recipes in Markdown and the image each one belongs to.
import { parseOptions } from './options.js';

const TAG_BODY = `(?:"[^"]*"|'[^']*'|[^'">])*`;
const MD_IMAGE = String.raw`!\[(?:[^\]\\\n]|\\.)*\]\(\s*(?:<[^>\n]*>|(?:[^()\s]|\([^()\s]*\))+)(?:\s+(?:"[^"\n]*"|'[^'\n]*'))?\s*\)`;
const IMAGE = new RegExp(
  `<picture\\b${TAG_BODY}>[\\s\\S]*?</picture>|<img\\b${TAG_BODY}>|${MD_IMAGE}`, 'gi');
const COMMENT = /^ {0,3}<!--[ \t]*shot(?=\s)([\s\S]*?)-->/gm;
// Only blank space and wrappers such as <p align="center"> or a link may sit between.
const BETWEEN = /^(?:\s|<(?:p|div|a|h[1-6])\b[^>]*>|\[)*$/i;

// Blank out code so that examples in a README are never executed. Keeps offsets.
export function maskCode(markdown) {
  const blank = (text) => text.replace(/[^\r\n]/g, ' ');
  let fence = null;
  // Windows editors may start a file with a byte order mark.
  const source = markdown.replace(/^\uFEFF/, ' ').split(/(?<=\n)/);
  const closes = (from, open) => source.slice(from)
    .some((line) => new RegExp(`^\\s*${open}${open[0]}*\\s*$`).test(line.trimEnd()));
  const lines = source.map((line, i) => {
    let mark = /^\s*(`{3,}|~{3,})(.*)/.exec(line);
    // Four or more spaces: a fence in a list, or plain text in a code block. Require an end.
    if (!fence && mark && /^ {4}/.test(line) && !closes(i + 1, mark[1])) mark = null;
    if (fence) {
      if (mark && mark[1].startsWith(fence) && !mark[2].trim()) fence = null;
      return blank(line);
    }
    if (mark) {
      fence = mark[1];
      return blank(line);
    }
    return /^ {0,3}<!--/.test(line) ? line : line.replace(/(`+)(?!`).*?[^`]\1(?!`)/g, blank);
  });
  return lines.join('').replace(/<(pre|code)\b[^>]*>[\s\S]*?<\/\1>/gi, blank);
}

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

function readImage(text, start) {
  const image = { start, end: start + text.length, text, dark: null, recipe: null };
  if (text.startsWith('!')) {
    const match = /^!\[((?:[^\]\\]|\\.)*)\]\(\s*(<[^>]*>|(?:[^()\s]|\([^()\s]*\))+)(?:\s+(?:"([^"]*)"|'([^']*)'))?/.exec(text);
    const title = match[3] ?? match[4] ?? '';
    if (/^shot:/.test(title)) image.recipe = title.slice(5);
    const keep = image.recipe === null && title ? title : undefined;
    return { ...image, title: keep, alt: match[1].replace(/\\(.)/g, '$1'), light: filePath(match[2]) };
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

export function findShots(markdown) {
  const masked = maskCode(markdown);
  const images = [...masked.matchAll(IMAGE)]
    .map((m) => readImage(markdown.slice(m.index, m.index + m[0].length), m.index));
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
    if (image.recipe !== null && !claimed.has(image)) add(image.recipe, image, image.start, false);
  }
  return shots.sort((a, b) => a.line - b.line);
}
