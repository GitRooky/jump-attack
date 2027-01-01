import { existsSync, mkdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createApp } from './app.ts';
import { openDb } from './db.ts';

/**
 * The whole server: one SQLite file, one HTTP listener.
 *   PORT      port to listen on (default 8787)
 *   HOST      address to bind (default 0.0.0.0, so a phone on the same Wi-Fi can reach it)
 *   DB_PATH   where the database lives (default server/data/jumpattack.db)
 *   WEB_ROOT  a built web app to serve at / (default mobile/dist, used when it has been built)
 */
const port = Number(process.env.PORT ?? 8787);
const host = process.env.HOST ?? '0.0.0.0';
const file = process.env.DB_PATH ?? fileURLToPath(new URL('../data/jumpattack.db', import.meta.url));
const webRoot = process.env.WEB_ROOT ?? fileURLToPath(new URL('../../mobile/dist', import.meta.url));
const hasWeb = existsSync(join(webRoot, 'index.html'));

mkdirSync(dirname(file), { recursive: true });
const db = openDb(file);
const server = createServer(createApp(db, { webRoot: hasWeb ? webRoot : null }));

server.listen(port, host, () => {
  console.log(`jump-attack server listening on http://${host}:${port} (database: ${file})`);
  console.log(
    hasWeb
      ? `serving the web app from ${webRoot} — open http://<this machine>:${port}/ on any device`
      : 'no web build found: run `npm run build:web` in mobile/ to serve the app from this same address',
  );
});

const stop = () => {
  server.close(() => {
    db.close();
    process.exit(0);
  });
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
