// Author: Minakus
// Take (or check) every shot of one Markdown file.
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, relative } from 'node:path';
import { capture } from './capture.js';
import { compare } from './compare.js';
import { insideRoot, outputPath, projectRoot } from './paths.js';
import { findShots } from './parse.js';
import { darkName, picture, splice } from './rewrite.js';
import { serve } from './server.js';
import { readText, terminalPage } from './terminal.js';

export async function loadShots(file, only) {
  const markdown = await readFile(file, 'utf8');
  const shots = findShots(markdown);
  const wanted = only
    ? shots.filter((shot) => shot.image.light.includes(only.replace(/\\/g, '/')))
    : shots;
  return { file, markdown, shots: wanted };
}

// The pictures one shot produces: [{ scheme, path, name }]
export function outputs(shot, file, root = projectRoot(file)) {
  const { light, dark } = shot.image;
  const names = [['light', light]];
  if (dark || shot.dark) names.push(['dark', dark ?? darkName(light)]);
  // A terminal without a dark twin is drawn dark, as terminals usually look.
  if (shot.term && names.length === 1) names[0][0] = 'dark';
  return names.map(([scheme, name]) => ({ scheme, name, path: outputPath(root, dirname(file), name) }));
}

async function takeShot(shot, targets, { file, root, server, cdp, timeout }) {
  const text = shot.term
    && readText(await readFile(insideRoot(root, dirname(file), shot.term)));
  const url = shot.url && server.urlFor(dirname(file), shot.url);
  const taken = [];
  for (const target of targets) {
    const html = shot.term
      ? terminalPage(text, { scheme: target.scheme, title: shot.title }) : undefined;
    const selector = shot.selector ?? (shot.term ? 'figure' : undefined);
    taken.push({ ...target,
      ...await capture(cdp, { ...shot, selector }, { url, html, scheme: target.scheme, timeout }) });
  }
  return taken;
}

export async function runFile({ file, markdown, shots }, { cdp, check, timeout, tolerance, threshold, report }) {
  const root = projectRoot(file);
  const server = await serve(root);
  const edits = [];
  try {
    for (const shot of shots) {
      const where = `${relative(process.cwd(), file) || file}:${shot.line}`;
      try {
        const targets = outputs(shot, file, root);
        const taken = await takeShot(shot, targets, { file, root, server, cdp, timeout });
        for (const { path, name, png, scheme } of taken) {
          const old = existsSync(path) ? await readFile(path) : null;
          const diff = old && compare(old, png, { tolerance, threshold });
          if (check) {
            if (!old) report('stale', name, `missing (${where})`);
            else report(diff.stale ? 'stale' : 'ok', name, diff.stale ? `${diff.reason} (${where})` : '');
          } else if (diff?.identical) {
            report('ok', name, 'unchanged');
          } else {
            await mkdir(dirname(path), { recursive: true });
            await writeFile(path, png);
            report('wrote', name, diff ? diff.reason : `new, ${scheme}`);
          }
        }
        if (shot.dark && !shot.image.dark) {
          if (check) report('stale', shot.image.light, `no dark <picture> in the file yet (${where})`);
          else edits.push({ start: shot.image.start, end: shot.image.end,
            text: picture(shot, taken[0].width, markdown) });
        }
      } catch (error) {
        report('error', shot.image.light || '(no image path)', `${error.message} (${where})`);
      }
    }
  } finally {
    server.close();
  }
  if (edits.length) {
    await writeFile(file, splice(markdown, edits));
    report('wrote', relative(process.cwd(), file) || file, 'added light/dark <picture>');
  }
}
