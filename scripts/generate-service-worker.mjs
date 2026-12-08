import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const assets = (await readdir(path.join(dist, 'assets'), {withFileTypes: true}))
  .filter(x => x.isFile() && /\.(js|css)$/.test(x.name)).map(x => '/assets/' + x.name).sort();
if (!assets.some(x => x.endsWith('.js')) || !assets.some(x => x.endsWith('.css'))) throw new Error('Missing JS/CSS');
const urls = ['/unit-adsterra-loader.js', ...assets, '/icons/unit-converter.svg', '/', '/manifest.webmanifest', '/third-party-notices.txt'];
const hash = createHash('sha256');
for (const url of urls) {
  const bytes = await readFile(path.join(dist, url === '/' ? 'index.html' : url.slice(1)));
  hash.update(url); hash.update('\0'); hash.update(bytes); hash.update('\0');
}
const cacheName = 'unit-converter-' + hash.digest('hex').slice(0, 16) + '-phase77-pause';
const source = `const CACHE_NAME = ${JSON.stringify(cacheName)};
const CACHE_PREFIX = 'unit-converter-';
const PRECACHE_URLS = ${JSON.stringify(urls, null, 2)};

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

async function networkFirst(request, cacheKey) {
  try {
    const response = await fetch(request);
    if (response.ok) {
      const cache = await caches.open(CACHE_NAME);
      await cache.put(cacheKey, response.clone());
      return response;
    }
    const cached = await caches.match(cacheKey);
    return cached || response;
  } catch {
    return (await caches.match(cacheKey)) || Response.error();
  }
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (url.pathname === '/unit-adsterra-loader.js') {
    event.respondWith(caches.open(CACHE_NAME).then(cache => cache.match('/unit-adsterra-loader.js')).then(hit => hit || Response.error()));
    return;
  }

  if (url.pathname === '/third-party-notices.txt') {
    event.respondWith(caches.match('/third-party-notices.txt').then(cached => cached || fetch(request)));
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(networkFirst(request, '/'));
    return;
  }

  if (url.pathname === '/manifest.webmanifest' || url.pathname === '/icons/unit-converter.svg') {
    event.respondWith(networkFirst(request, url.pathname));
    return;
  }

  event.respondWith((async () => {
    const cached = await caches.match(request);
    if (cached) return cached;

    const response = await fetch(request);
    if (response.ok) {
      const cache = await caches.open(CACHE_NAME);
      await cache.put(request, response.clone());
    }
    return response;
  })());
});
`;
await writeFile(path.join(dist, "sw.js"), source, "utf8");
