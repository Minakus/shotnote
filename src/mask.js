// Author: Minakus
// Blank out everything Markdown shows as code (or does not show at all), keeping every offset,
// so that examples are never executed. A line scanner, not a full Markdown parser.
import { codeSpans, maskHtml } from './inline.js';

const QUOTE = /^ {0,3}> ?/;
const LIST = /^ {0,3}(?:[-+*]|\d{1,9}[.)])(?: {1,4}(?! )| (?= {4})|$)/;
const FENCE = /^ {0,3}(`{3,}(?=[^`]*$)|~{3,})/;
const RULE = /^ {0,3}([-*_])(?: *\1){2,} *$/;
const HEADING = /^ {0,3}#{1,6}(\s|$)/;
const UNDERLINE = /^ {0,3}(=+|-+) *$/;
// Tags that start an HTML block even in the middle of a paragraph. It ends at a blank line.
const BLOCK_TAG = /^ {0,3}<\/?(address|article|aside|blockquote|body|caption|center|dd|details|dialog|div|dl|dt|fieldset|figcaption|figure|footer|form|h[1-6]|head|header|hr|html|iframe|legend|li|link|main|menu|nav|ol|optgroup|option|p|section|source|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul)(?=[\s/>]|$)/i;
// Any other tag does so only when it stands alone and no paragraph is open.
const LONE_TAG = /^ {0,3}<\/?[a-z][\w-]*(?:"[^"]*"|'[^']*'|[^'"<>])*>\s*$/i;

const blank = (text) => text.replace(/[^\r\n]/g, ' ');

// Tabs in the leading markers count to the next multiple of four.
const expand = (line) => line.replace(/^[ \t>*+\-\d.)]+/, (head) => {
  let out = '';
  for (const char of head) out += char === '\t' ? ' '.repeat(4 - (out.length % 4)) : char;
  return out;
});

// Strip the markers of the containers that are still open. A width of 0 means a quote.
function follow(line, stack) {
  let rest = line;
  let kept = 0;
  for (const width of stack) {
    if (width === 0 && QUOTE.test(rest)) rest = rest.replace(QUOTE, '');
    else if (width && rest.startsWith(' '.repeat(width))) rest = rest.slice(width);
    else if (!(width && !rest.trim())) break;
    kept++;
  }
  return { rest, kept };
}

function open(text, stack) {
  let rest = text;
  for (;;) {
    const marker = !RULE.test(rest) && (QUOTE.exec(rest) ?? LIST.exec(rest));
    if (!marker) return rest;
    stack.push(marker[0].includes('>') ? 0 : marker[0].length);
    rest = rest.slice(marker[0].length);
  }
}

function maskBlocks(lines) {
  const stack = [];
  let fence = null; // { mark, depth }
  let comment = false;
  let html = false;
  let paragraph = false; // indented code cannot interrupt one
  return lines.map((line) => {
    const expanded = expand(line.trimEnd());
    const followed = follow(expanded, stack);
    if (fence && followed.kept >= fence.depth) {
      // Inside a fence nothing opens: a ">" or "-" there is just text.
      const end = FENCE.exec(follow(expanded, stack.slice(0, fence.depth)).rest);
      if (end && end[1].startsWith(fence.mark) && end[0].length === end.input.length) fence = null;
      return blank(line);
    }
    fence = null; // its quote or list item has ended
    const depth = followed.kept;
    stack.length = depth;
    const rest = open(followed.rest, stack);
    const opened = stack.length > depth;
    if (comment) {
      comment = !line.includes('-->');
      return blank(line);
    }
    if (!rest.trim() || opened) html = false;
    // A comment that is not a recipe hides what it holds.
    if (/^ {0,3}<!--(?![ \t]*shot)/i.test(rest)) {
      comment = !line.includes('-->');
      paragraph = false;
      return blank(line);
    }
    if (html) return line;
    const mark = FENCE.exec(rest);
    if (mark) {
      fence = { mark: mark[1], depth: stack.length };
      paragraph = false;
      return blank(line);
    }
    if (/^ {4}/.test(rest) && rest.trim() && (!paragraph || opened)) return blank(line);
    if (BLOCK_TAG.test(rest) || (!paragraph && LONE_TAG.test(rest))) html = true;
    paragraph = rest.trim() !== '' && !HEADING.test(rest) && !RULE.test(rest)
      && !(paragraph && UNDERLINE.test(rest)) && !/^ {0,3}<!--.*-->\s*$/.test(rest);
    return line;
  });
}

// A `code span` may run over the lines of one paragraph, never into another block.
function maskSpans(lines) {
  let chunk = '';
  let out = '';
  const flush = () => {
    out += codeSpans(chunk);
    chunk = '';
  };
  for (const line of lines) {
    const own = !line.trim() || HEADING.test(line) || RULE.test(line.trimEnd()) || UNDERLINE.test(line.trimEnd())
      || BLOCK_TAG.test(line) || /^\s*(<!--|>|[-+*]\s|\d+[.)]\s|\|)/.test(line);
    if (!own) {
      chunk += line;
      continue;
    }
    flush();
    // A recipe comment keeps its backticks. A list item or quote may continue on the next lines.
    if (/^\s*<!--/.test(line)) out += line;
    else if (/^\s*(>|[-+*]\s|\d+[.)]\s)/.test(line)) chunk = line;
    else out += codeSpans(line);
  }
  flush();
  return out;
}

export function maskCode(markdown) {
  // Windows editors may start a file with a byte order mark.
  const lines = markdown.replace(/^\uFEFF/, ' ').split(/(?<=\n)/);
  return maskHtml(maskSpans(maskBlocks(lines)), blank);
}
