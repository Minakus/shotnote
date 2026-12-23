// Author: Minakus
// Turn a plain image into a light/dark <picture>. Only once; later runs leave it alone.

const escape = (text) => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;')
  .replace(/</g, '&lt;').replace(/>/g, '&gt;');
const href = (path) => path.replace(/[%\s"<>#?]/g, encodeURIComponent);

export const darkName = (light) => light.replace(/\.png$/i, '-dark.png');

export function picture(shot, width, markdown) {
  const { image, fromComment } = shot;
  const before = markdown.slice(markdown.lastIndexOf('\n', image.start - 1) + 1, image.start)
    .replace('\uFEFF', '');
  const after = markdown.slice(image.end).split('\n')[0].trim();
  // Inside a link or a line with other text, a multi-line block would break the Markdown.
  const inline = before.trim() !== '' || after !== '';
  const eol = markdown.includes('\r\n') ? '\r\n' : '\n';
  const keep = fromComment ? '' : ` data-shot="${escape(image.recipe.trim())}"`;
  const size = /\swidth\s*=\s*["']?([\d%]+)/i.exec(image.text)?.[1] ?? width;
  const parts = [
    `<picture${keep}>`,
    `<source media="(prefers-color-scheme: dark)" srcset="${href(darkName(image.light))}">`,
    `<img alt="${escape(image.alt)}" src="${href(image.light)}" width="${size}">`,
    '</picture>',
  ];
  if (inline) return parts.join('');
  return [parts[0], `  ${parts[1]}`, `  ${parts[2]}`, parts[3]].join(eol + before);
}

// edits: [{ start, end, text }], non-overlapping.
export function splice(markdown, edits) {
  return [...edits].sort((a, b) => b.start - a.start)
    .reduce((text, edit) => text.slice(0, edit.start) + edit.text + text.slice(edit.end), markdown);
}
