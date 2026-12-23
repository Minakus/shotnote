// Author: Minakus
// Local pages are served from the project folder on a random loopback port. Opening them as
// file:// would let a page read any file on the machine and put it into a screenshot.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, relative } from 'node:path';
import { insideRoot } from './paths.js';

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
};

export async function serve(root) {
  const server = createServer(async (request, response) => {
    try {
      // Blocks DNS rebinding: only our own loopback address may ask.
      if (request.headers.host !== `127.0.0.1:${server.address().port}`) throw new Error('host');
      const path = decodeURIComponent(new URL(request.url, 'http://x').pathname).slice(1);
      // Dot files (.env, .git) are never part of a page.
      if (path.split(/[\\/]/).some((part) => part.startsWith('.'))) throw new Error('hidden');
      let file = insideRoot(root, root, path || '.');
      if ((await stat(file)).isDirectory()) file = insideRoot(root, root, join(path, 'index.html'));
      const body = await readFile(file);
      response.writeHead(200, { 'content-type': TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream' });
      response.end(body);
    } catch {
      response.writeHead(404).end('not found');
    }
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const origin = `http://127.0.0.1:${server.address().port}`;
  return {
    urlFor(base, url) {
      if (/^https?:\/\//i.test(url)) return url;
      const [, path, suffix] = /^([^?#]*)(.*)$/.exec(url);
      const file = insideRoot(root, base, path);
      const parts = relative(root, file).split(/[\\/]/).map(encodeURIComponent);
      return `${origin}/${parts.join('/')}${suffix}`;
    },
    close() {
      server.closeAllConnections();
      server.close();
    },
  };
}
