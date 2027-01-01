import { createReadStream, statSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, resolve, sep } from 'node:path';

/**
 * Serves the app's web build (mobile/dist) from the same address as the API, so one URL is the whole platform: open
 * it on an iPhone, an iPad and a MacBook and all three talk to the same database. Files that exist are sent as they
 * are; any other page-like path gets index.html, because the web build is a single-page app whose router keeps the
 * path in the address bar.
 */

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.mp4': 'video/mp4',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
};

/**
 * The web build keeps its data in SQLite compiled to WebAssembly, which needs SharedArrayBuffer, which browsers only
 * hand to a cross-origin-isolated page. On GitHub Pages a service worker adds these; here the server can just say so.
 */
const ISOLATE = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

function kind(path: string): 'file' | 'dir' | null {
  try {
    const stat = statSync(path);
    return stat.isFile() ? 'file' : stat.isDirectory() ? 'dir' : null;
  } catch {
    return null;
  }
}

const isFile = (path: string): boolean => kind(path) === 'file';

/** The file a URL path means inside `root`, or null when it escapes the directory or cannot be decoded. */
function inside(root: string, pathname: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (decoded.includes('\0')) return null;
  // `./` in front turns an absolute path into a relative one, so `resolve` walks it under `root` — and `..` that
  // climbs out lands outside `root`, which the prefix check then refuses.
  const target = resolve(root, `.${decoded}`);
  if (target !== root && !target.startsWith(root + sep)) return null;
  return target;
}

function error(res: ServerResponse, status: number, code: string, message: string): void {
  const body = JSON.stringify({ error: { code, message } });
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}

function send(res: ServerResponse, file: string, pathname: string, head: boolean): void {
  const type = TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream';
  const size = statSync(file).size;
  // Hashed build output never changes; everything else has to be revalidated so a new build lands on the next visit.
  const cache = pathname.startsWith('/_expo/static/') ? 'public, max-age=31536000, immutable' : 'no-cache';
  res.writeHead(200, { 'Content-Type': type, 'Content-Length': size, 'Cache-Control': cache, ...ISOLATE });
  if (head) {
    res.end();
    return;
  }
  createReadStream(file).pipe(res);
}

/** A request handler for `webRoot`, or null when there is no built web app to serve. */
export function createWebHandler(webRoot: string | null): ((req: IncomingMessage, res: ServerResponse) => void) | null {
  if (!webRoot) return null;
  const root = resolve(webRoot);
  const index = resolve(root, 'index.html');
  if (!isFile(index)) return null;

  return (req, res) => {
    const method = (req.method ?? 'GET').toUpperCase();
    if (method !== 'GET' && method !== 'HEAD') {
      req.resume(); // drain any body so the socket is not reset before the answer is read
      error(res, 405, 'method_not_allowed', 'the web app is read-only; the API lives under /api/');
      return;
    }
    const pathname = (req.url ?? '/').split('?')[0] || '/';
    const target = inside(root, pathname);
    if (!target) {
      error(res, 400, 'bad_path', 'that path cannot be read');
      return;
    }
    if (isFile(target)) {
      send(res, target, pathname, method === 'HEAD');
      return;
    }
    // A folder with a page of its own (the product page in dist/intro/) is served as a folder, as any web server would:
    // bare `/intro` redirects to `/intro/`, whose index.html is then sent instead of the app shell.
    if (kind(target) === 'dir') {
      if (!pathname.endsWith('/')) {
        res.writeHead(302, { Location: `${pathname}/` }).end();
        return;
      }
      const inDir = resolve(target, 'index.html');
      if (isFile(inDir)) {
        send(res, inDir, pathname, method === 'HEAD');
        return;
      }
    }
    // A missing file with an extension is a broken asset, not a page: an app route never ends in `.js`.
    if (extname(pathname)) {
      error(res, 404, 'not_found', `no file at ${pathname}`);
      return;
    }
    send(res, index, pathname, method === 'HEAD');
  };
}
