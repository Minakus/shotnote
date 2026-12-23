// Author: Minakus
// Blank out everything Markdown shows as code (or does not show at all), keeping every offset,
// so that examples are never executed. Follows quotes and lists, where code can hide.

const QUOTE = /^ {0,3}> ?/;
const LIST = /^ {0,3}(?:[-+*]|\d{1,9}[.)])(?: {1,4}(?! )| (?= {4})|$)/;
const FENCE = /^ {0,3}(`{3,}(?=[^`]*$)|~{3,})/;

const blank = (text) => text.replace(/[^\r\n]/g, ' ');
const expand = (line) => line.replace(/^[ \t>*+\-\d.)]+/, (head) => head.replace(/\t/g, '    '));

// Strip the markers of the open containers, then open new ones. Returns what is left.
function enter(line, stack) {
  let rest = line;
  let kept = 0;
  for (const width of stack) { // 0 = quote, otherwise the indent of a list item
    if (width === 0 && QUOTE.test(rest)) rest = rest.replace(QUOTE, '');
    else if (width && rest.startsWith(' '.repeat(width))) rest = rest.slice(width);
    else if (!(width && !rest.trim())) break;
    kept++;
  }
  const closed = kept < stack.length;
  stack.length = kept;
  for (;;) {
    const marker = QUOTE.exec(rest) ?? LIST.exec(rest);
    if (!marker) return { rest, closed, opened: stack.length > kept };
    stack.push(marker[0].includes('>') ? 0 : marker[0].length);
    rest = rest.slice(marker[0].length);
  }
}

function maskBlocks(lines) {
  const stack = [];
  let fence = null; // { mark, depth }
  let comment = false;
  let paragraph = false; // indented code cannot interrupt one
  return lines.map((line) => {
    const { rest, closed, opened } = enter(expand(line.trimEnd()), stack);
    if (fence && (stack.length < fence.depth || (closed && !rest.trim()))) fence = null;
    if (fence) {
      const end = FENCE.exec(rest);
      if (end && end[1].startsWith(fence.mark) && !rest.slice(end[0].length).trim()) fence = null;
      return blank(line);
    }
    if (comment) {
      comment = !line.includes('-->');
      return blank(line);
    }
    const open = FENCE.exec(rest);
    if (open) {
      fence = { mark: open[1], depth: stack.length };
      paragraph = false;
      return blank(line);
    }
    if (/^ {4}/.test(rest) && rest.trim() && (!paragraph || opened)) return blank(line);
    paragraph = rest.trim() !== '' && !/^ {0,3}#{1,6}(\s|$)/.test(rest);
    // A comment that is not a recipe hides what it holds.
    if (/^ {0,3}<!--(?![ \t]*shot)/i.test(rest)) {
      comment = !line.includes('-->');
      return blank(line);
    }
    return line;
  });
}

// `code` may run over several lines of one paragraph, never into a tag or a new block.
const SPAN = /(?<![`\\])(`+)(?!`)([\s\S]*?[^`])\1(?!`)/g;
const BREAKS = /^\s*(<|#|>|[-+*] |\d+[.)] |\||$)/;

function maskSpans(lines) {
  let chunk = '';
  let out = '';
  const flush = () => {
    out += chunk.replace(SPAN, blank);
    chunk = '';
  };
  for (const line of lines) {
    if (BREAKS.test(line)) {
      flush();
      // A recipe comment keeps its backticks; other lines lose their code spans.
      out += /^\s*<!--/.test(line) ? line : line.replace(SPAN, blank);
    } else chunk += line;
  }
  flush();
  return out;
}

export function maskCode(markdown) {
  // Windows editors may start a file with a byte order mark.
  const lines = markdown.replace(/^\uFEFF/, ' ').split(/(?<=\n)/);
  return maskSpans(maskBlocks(lines))
    .replace(/<pre\b[^>]*>[\s\S]*?(<\/pre>|$)/gi, blank)
    .replace(/<(code|script|style|textarea)\b[^>]*>[\s\S]*?<\/\1>/gi, blank);
}
