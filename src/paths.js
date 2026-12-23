// Author: Minakus
// A README must not be able to read or write files outside its own project.
import { existsSync, lstatSync, realpathSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

export function projectRoot(file, cwd = process.cwd()) {
  let dir = dirname(resolve(file));
  for (let current = dir; ; current = dirname(current)) {
    if (existsSync(join(current, '.git'))) return current;
    if (dirname(current) === current) break;
  }
  return isWithin(resolve(cwd), dir) ? resolve(cwd) : dir;
}

export function isWithin(root, target) {
  const rest = relative(root, target);
  return rest !== '..' && !rest.startsWith(`..${sep}`) && !isAbsolute(rest);
}

// Resolve symlinks of the part that already exists.
export function real(path) {
  if (existsSync(path)) return realpathSync(path);
  // Writing through a link whose target does not exist yet would create the file over there.
  if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error(`${path} is a broken link`);
  const parent = dirname(path);
  return parent === path ? path : join(real(parent), basename(path));
}

export function insideRoot(root, base, path) {
  if (isAbsolute(path) || /^[a-z][a-z\d+.-]*:/i.test(path)) {
    throw new Error(`use a relative path, not ${path}`);
  }
  const target = resolve(base, path);
  if (!isWithin(real(root), real(target))) throw new Error(`${path} is outside the project (${root})`);
  return target;
}

// .env, .git and friends never go into a picture. Judged by the name as written and on disk,
// so links and Windows short names do not get around it.
export function refuseDotFiles(root, path) {
  const names = [relative(root, path), relative(realpathSync.native(root), realpathSync.native(path))];
  if (names.some((name) => name.split(sep).some((part) => part.startsWith('.')))) {
    throw new Error('dot files and dot folders are never read into a picture');
  }
}

export function outputPath(root, base, path) {
  if (!/\.png$/i.test(path)) throw new Error(`the image must be a local .png file, got "${path}"`);
  return insideRoot(root, base, path);
}
