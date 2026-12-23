// Author: Minakus
// Take (or check) every shot of one Markdown file.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync, realpathSync } from 'node:fs';
import { dirname, relative } from 'node:path';
import { capture } from './capture.js';
import { compare } from './compare.js';
import { decode, replaceFile } from './files.js';
import { insideRoot, outputPath, projectRoot, refuseDotFiles } from './paths.js';
import { findShots } from './parse.js';
import { darkName, picture, splice } from './rewrite.js';
import { serve } from './server.js';
import { terminalPage } from './terminal.js';

export async function loadShots(file, only) {
  const bytes = await readFile(file);
  const markdown = decode(bytes);
  const all = findShots(markdown);
  const shots = only
    ? all.filter((shot) => shot.image.light.includes(only.replace(/\\/g, '/')))
    : all;
  return { file, bytes, markdown, all, shots };
}

// Two recipes writing one picture would undo each other for ever. Returns the complaints.
export function duplicates(loaded) {
  const seen = new Map();
  const found = [];
  for (const { file, all } of loaded) {
    const root = projectRoot(file);
    for (const shot of all) {
      let targets;
      try {
        targets = outputs(shot, file, root);
      } catch {
        continue; // reported when the shot runs
      }
      const where = `${relative(process.cwd(), file) || file}:${shot.line}`;
      for (const { name, path } of targets) {
        const real = existsSync(path) ? realpathSync.native(path) : path;
        const key = process.platform === 'linux' ? real : real.toLowerCase();
        if (seen.has(key)) found.push([name, `two recipes write this picture: ${seen.get(key)} and ${where}`]);
        else seen.set(key, where);
      }
    }
  }
  return found;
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
  let text;
  if (shot.term) {
    const path = insideRoot(root, dirname(file), shot.term);
    refuseDotFiles(root, path);
    text = decode(await readFile(path), { utf16: true });
  }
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

export async function runFile({ file, bytes, markdown, shots }, { cdp, check, timeout, tolerance, threshold, report }) {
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
    const name = relative(process.cwd(), file) || file;
    try {
      await replaceFile(file, bytes, splice(markdown, edits));
      report('wrote', name, 'added light/dark <picture>');
    } catch (error) {
      report('error', name, error.message);
    }
  }
}
