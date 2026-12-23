// Author: Minakus
// Code and comments inside running text.

// Blank `code spans`. A backslash escapes an opening backtick, never a closing one.
export function codeSpans(text) {
  const runs = [...text.matchAll(/`+/g)];
  let out = text;
  for (let i = 0; i < runs.length; i++) {
    const escaped = /\\*$/.exec(text.slice(0, runs[i].index))[0].length % 2;
    const start = runs[i].index + escaped;
    const length = runs[i][0].length - escaped;
    const end = length ? runs.findIndex((run, k) => k > i && run[0].length === length) : -1;
    if (end < 0) continue;
    const stop = runs[end].index + length;
    out = out.slice(0, start) + out.slice(start, stop).replace(/[^\r\n]/g, ' ') + out.slice(stop);
    i = end;
  }
  return out;
}

// A tag only hides its content when it starts a line; mentioned in a sentence, it is a word.
export function maskHtml(text, blank) {
  return text
    // A comment opened mid-sentence, closed later in the same paragraph.
    .replace(/<!--(?![ \t]*shot)(?:(?!\n[ \t]*\n|\n[ \t]*<!--)[\s\S])*?-->/gi, blank)
    .replace(/^[ \t>]*<(pre|script|style|textarea)\b[\s\S]*?(<\/\1>|(?![\s\S]))/gim, blank)
    .replace(/^[ \t>]*<code\b[^>]*>[\s\S]*?<\/code>/gim, blank)
    .replace(/<(pre|code)\b[^<>\n]*>[^\n]*?<\/\1>/gi, blank);
}
