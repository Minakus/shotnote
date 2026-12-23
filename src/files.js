// Author: Minakus
// Read the user's text without guessing, and never write over something we did not read.
import { randomBytes } from 'node:crypto';
import { realpath, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';

// PowerShell 5 writes UTF-16 when you redirect output with ">".
export function decode(buffer, { utf16 = false } = {}) {
  const wide = utf16 && buffer[0] === 0xff && buffer[1] === 0xfe;
  try {
    // A Markdown file keeps its byte order mark, so that it can be written back unchanged.
    return new TextDecoder(wide ? 'utf-16le' : 'utf-8', { fatal: true, ignoreBOM: !utf16 }).decode(buffer);
  } catch {
    throw new Error('this file is not UTF-8; save it as UTF-8 and run again');
  }
}

async function unchanged(path, original) {
  const now = await readFile(path).catch(() => null);
  if (!now?.equals(original)) {
    throw new Error('the file changed while shotnote was running, so it was not rewritten; run it again');
  }
}

// Write next to the file, look once more, then swap. A half-written README cannot happen.
export async function replaceFile(file, original, text) {
  const path = await realpath(file); // keep a symlink a symlink
  const temp = `${path}.${randomBytes(4).toString('hex')}.tmp`;
  await writeFile(temp, text, { flag: 'wx', mode: (await stat(path)).mode });
  try {
    for (let attempt = 1; ; attempt++) {
      await unchanged(path, original);
      try {
        return await rename(temp, path);
      } catch (error) {
        // Windows: a virus scanner or an editor may hold the file for a moment.
        if (attempt === 10 || !['EPERM', 'EACCES', 'EBUSY'].includes(error.code)) throw error;
        await new Promise((done) => setTimeout(done, 100));
      }
    }
  } finally {
    await unlink(temp).catch(() => {}); // gone already when the swap worked
  }
}
