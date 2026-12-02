/**
 * The page is never cached by the browser, whether it comes back as 200 or as 304 Not Modified. A 304 used to
 * carry the static plugin's `public, max-age=604800, immutable`, and browsers update a stored copy's headers
 * from a 304, so the page itself became "fresh for a week" and kept opening the old build after a deploy.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createRequire } from 'module';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const Fastify = require('../backend/node_modules/fastify');
const { registerPageCaching, isPagePath } = require('../backend/lib/pageCache.js');

let app, dir;
beforeAll(async () => {
  dir = mkdtempSync(path.join(tmpdir(), 'pagecache-'));
  mkdirSync(path.join(dir, 'assets'));
  writeFileSync(path.join(dir, 'index.html'), '<!doctype html><script type="module" src="/assets/index-AAA.js"></script>');
  writeFileSync(path.join(dir, 'assets', 'index-AAA.js'), 'export {}');
  writeFileSync(path.join(dir, 'logo.png'), 'png');
  app = Fastify();
  // the server's own static setup
  app.register(require('../backend/node_modules/@fastify/static'), {
    root: dir, prefix: '/', maxAge: 7 * 24 * 60 * 60 * 1000, immutable: true,
    setHeaders(res, filePath) { if (filePath.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache'); },
    wildcard: false,
  });
  registerPageCaching(app);
  app.get('/api/thing', async () => ({ ok: true }));
  app.setNotFoundHandler((req, reply) => (/\.[a-zA-Z0-9]+$/.test(req.url.split('?')[0]) ? reply.code(404).send('Not found') : reply.sendFile('index.html')));
  await app.ready();
});
afterAll(async () => { await app.close(); rmSync(dir, { recursive: true, force: true }); });

const get = (url, headers = {}) => app.inject({ method: 'GET', url, headers });
const NO_STORE = 'no-store, no-cache, must-revalidate';

describe('the page', () => {
  it.each(['/', '/hr', '/hr/123', '/detail/10', '/index.html'])('%s is sent with no-store', async (url) => {
    const r = await get(url);
    expect(r.statusCode).toBe(200);
    expect(r.headers['cache-control']).toBe(NO_STORE);
  });

  it.each(['/', '/hr', '/detail/10', '/index.html'])('%s: a revalidation that says "not modified" is also no-store, never immutable', async (url) => {
    const first = await get(url);
    const again = await get(url, { 'if-none-match': first.headers.etag });
    expect(again.statusCode).toBe(304);
    expect(again.headers['cache-control']).toBe(NO_STORE);
    const byDate = await get(url, { 'if-modified-since': first.headers['last-modified'] });
    expect(byDate.statusCode).toBe(304);
    expect(byDate.headers['cache-control']).toBe(NO_STORE);
  });
});

describe('everything else keeps its caching', () => {
  it('a hashed asset keeps the week-long immutable cache, on a 200 and on a 304', async () => {
    const first = await get('/assets/index-AAA.js');
    expect(first.headers['cache-control']).toBe('public, max-age=604800, immutable');
    const again = await get('/assets/index-AAA.js', { 'if-none-match': first.headers.etag });
    expect(again.statusCode).toBe(304);
    expect(again.headers['cache-control']).toBe('public, max-age=604800, immutable');
  });
  it('an image is cached as before, and an API answer is left alone', async () => {
    expect((await get('/logo.png')).headers['cache-control']).toBe('public, max-age=604800, immutable');
    expect((await get('/api/thing')).headers['cache-control']).toBeUndefined();
  });
});

describe('isPagePath', () => {
  it('is true for the page and the app\'s addresses, false for files and the API', () => {
    for (const u of ['/', '/hr', '/hr/new/support', '/detail/10', '/tenders/open-3-5', '/index.html', '/hr?x=1']) expect(isPagePath(u), u).toBe(true);
    for (const u of ['/assets/index-AAA.js', '/logo.png', '/fonts/kalimati.woff2', '/favicon.png', '/api/hr/people', '/api/auth/config']) expect(isPagePath(u), u).toBe(false);
  });
});
