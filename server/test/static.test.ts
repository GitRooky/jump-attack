import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';

import { createApp } from '../src/app.ts';
import { openDb, type Db } from '../src/db.ts';

/** The web build served from the API's own address: one URL for pages and data, on every device. */
type Json = Record<string, any>;
const readJson = async (res: Response): Promise<Json> => (await res.json()) as Json;

let dist: string;
let db: Db;
let server: Server;
let base: string;

before(async () => {
  dist = mkdtempSync(join(tmpdir(), 'ja-web-'));
  mkdirSync(join(dist, '_expo', 'static', 'js', 'web'), { recursive: true });
  mkdirSync(join(dist, 'intro'), { recursive: true });
  writeFileSync(join(dist, 'index.html'), '<!doctype html><title>app shell</title>');
  writeFileSync(join(dist, '_expo', 'static', 'js', 'web', 'entry-abc123.js'), 'console.log("bundle")');
  writeFileSync(join(dist, 'intro', 'index.html'), '<!doctype html><title>product page</title>');

  db = openDb(':memory:');
  server = createServer(createApp(db, { webRoot: dist }));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  base = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
});

async function stop(http: Server, database: Db): Promise<void> {
  // `fetch` keeps its connections alive, and a server waits for them before it closes: cut them or the test run hangs.
  http.closeAllConnections();
  await new Promise<void>((resolve) => http.close(() => resolve()));
  database.close();
}

after(async () => {
  await stop(server, db);
  rmSync(dist, { recursive: true, force: true });
});

describe('the web build on the API address', () => {
  it('serves the app shell at / and tells the browser it may use SharedArrayBuffer', async () => {
    const res = await fetch(`${base}/`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') ?? '', /text\/html/);
    assert.equal(await res.text(), '<!doctype html><title>app shell</title>');
    assert.equal(res.headers.get('cross-origin-opener-policy'), 'same-origin');
    assert.equal(res.headers.get('cross-origin-embedder-policy'), 'require-corp');
  });

  it('serves a real file under its own path, cacheable forever because its name is hashed', async () => {
    const res = await fetch(`${base}/_expo/static/js/web/entry-abc123.js`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') ?? '', /javascript/);
    assert.match(res.headers.get('cache-control') ?? '', /immutable/);
    assert.equal(await res.text(), 'console.log("bundle")');
  });

  it('gives a page-like path the app shell, so a deep link works after a reload', async () => {
    const res = await fetch(`${base}/roster`);
    assert.equal(res.status, 200);
    assert.match(await res.text(), /app shell/);
    assert.equal(res.headers.get('cache-control'), 'no-cache', 'the shell must be revalidated so a new build lands');
  });

  it('serves a nested static site as itself rather than the shell', async () => {
    const res = await fetch(`${base}/intro/index.html`);
    assert.equal(res.status, 200);
    assert.match(await res.text(), /product page/);

    const bare = await fetch(`${base}/intro`, { redirect: 'manual' });
    assert.equal(bare.status, 302, 'a folder without its slash redirects, like any web server');
    assert.equal(bare.headers.get('location'), '/intro/');

    const folder = await fetch(`${base}/intro/`);
    assert.equal(folder.status, 200);
    assert.match(await folder.text(), /product page/);
  });

  it('answers a missing asset with 404 instead of the shell', async () => {
    const res = await fetch(`${base}/_expo/static/js/web/gone.js`);
    assert.equal(res.status, 404);
    const body = await readJson(res);
    assert.equal(body.error.code, 'not_found');
  });

  it('refuses to read files outside the web root', async () => {
    for (const path of ['/../package.json', '/%2e%2e/package.json', '/..%2fpackage.json']) {
      const res = await fetch(`${base}${path}`);
      assert.ok(res.status === 400 || res.status === 404, `${path} answered ${res.status}`);
      const text = await res.text();
      assert.ok(!text.includes('jump-attack-server'), `${path} must not leak the server's own files`);
    }
  });

  it('keeps the API working at the same address', async () => {
    const health = await fetch(`${base}/api/v1/health`);
    assert.equal(health.status, 200);
    assert.equal((await readJson(health)).service, 'jump-attack');
    assert.equal(health.headers.get('cross-origin-resource-policy'), 'cross-origin');

    const missing = await fetch(`${base}/api/v1/nope`);
    assert.equal(missing.status, 404);
    assert.equal((await readJson(missing)).error.code, 'not_found', 'an unknown API route is JSON, not the shell');
  });

  it('answers a cross-origin preflight, so pages hosted elsewhere (GitHub Pages) can call it', async () => {
    const res = await fetch(`${base}/api/v1/backups`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://gitrooky.github.io',
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'authorization,content-type',
      },
    });
    assert.equal(res.status, 204);
    assert.equal(res.headers.get('access-control-allow-origin'), '*');
    assert.match(res.headers.get('access-control-allow-headers') ?? '', /Authorization/);
    assert.match(res.headers.get('access-control-allow-methods') ?? '', /POST/);
    assert.equal(res.headers.get('cross-origin-resource-policy'), 'cross-origin');
  });

  it('is read-only: a POST to a page path is refused', async () => {
    const res = await fetch(`${base}/`, { method: 'POST', body: '{}' });
    assert.equal(res.status, 405);
    assert.equal((await readJson(res)).error.code, 'method_not_allowed');
  });

  it('leaves the API alone when no web build is configured', async () => {
    const alone = openDb(':memory:');
    const plain = createServer(createApp(alone));
    await new Promise<void>((resolve) => plain.listen(0, '127.0.0.1', resolve));
    const address = plain.address();
    const url = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
    const res = await fetch(`${url}/`);
    assert.equal(res.status, 404);
    assert.equal((await readJson(res)).error.code, 'not_found');
    await stop(plain, alone);
  });
});
