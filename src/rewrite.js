// Author: Minakus
// Turn a plain image into a light/dark <picture>. Only once; later runs leave it alone.

const escape = (text) => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;')
  .replace(/</g, '&lt;').replace(/>/g, '&gt;');
// A comma would split a srcset, and a bare & could be read as an entity.
const href = (path) => path.replace(/[%\s"<>#?,&]/g, encodeURIComponent);

const OPENING = /^<picture\b(?:"[^"]*"|'[^']*'|[^'">])*>/i;

export const darkName = (light) => light.replace(/\.png$/i, '-dark.png');

export function picture(shot, width, markdown) {
  const { image, fromComment } = shot;
  const before = markdown.slice(markdown.lastIndexOf('\n', image.start - 1) + 1, image.start)
    .replace('\uFEFF', '');
  const after = markdown.slice(image.end).split('\n')[0].trim();
  // Inside a link or a line with other text, a multi-line block would break the Markdown.
  const inline = before.trim() !== '' || after !== '';
  const eol = markdown.includes('\r\n') ? '\r\n' : '\n';
  const source = `<source media="(prefers-color-scheme: dark)" srcset="${href(darkName(image.light))}">`;
  // An existing <picture> keeps its sources and attributes; it only gains the dark one.
  if (/^<picture/i.test(image.text)) {
    const gap = inline ? '' : `${eol}${before}  `;
    return image.text.replace(OPENING, (tag) => tag + gap + source);
  }
  let img;
  if (/^<img/i.test(image.text)) {
    img = /\swidth\s*=/i.test(image.text) ? image.text : image.text.replace(/^<img/i, `<img width="${width}"`);
  } else {
    const title = image.title ? ` title="${escape(image.title)}"` : '';
    img = `<img alt="${escape(image.alt)}" src="${href(image.light)}"${title} width="${width}">`;
  }
  const keep = fromComment || /\sdata-shot\s*=/i.test(img) ? '' : ` data-shot="${escape(image.recipe.trim())}"`;
  const parts = [`<picture${keep}>`, source, img, '</picture>'];
  if (inline) return parts.join('');
  return [parts[0], `  ${parts[1]}`, `  ${parts[2]}`, parts[3]].join(eol + before);
}

// edits: [{ start, end, text }], non-overlapping.
export function splice(markdown, edits) {
  return [...edits].sort((a, b) => b.start - a.start)
    .reduce((text, edit) => text.slice(0, edit.start) + edit.text + text.slice(edit.end), markdown);
}
