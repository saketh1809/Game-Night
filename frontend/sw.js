/* Game Night service worker (rendered by Flask; version {{ version }}).
   Static files are precached so solo Sudoku and Quick Words work offline.
   API and Socket.IO traffic is never cached. */
const VERSION = '{{ version }}'
const CACHE = `game-night-${VERSION}`
const PRECACHE = {{ precache | safe }}

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE)).catch(() => undefined))
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('game-night-') && k !== CACHE) await caches.delete(k)
    await self.clients.claim()
  })())
})

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting()
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  const url = new URL(req.url)
  if (req.method !== 'GET' || url.origin !== location.origin) return
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/socket.io') || url.pathname === '/healthz' || url.pathname === '/sw.js') return
  if (req.mode === 'navigate') {
    // network first for pages, cached app shell when offline
    event.respondWith(fetch(req).then((res) => {
      const copy = res.clone()
      caches.open(CACHE).then((c) => c.put('/', copy))
      return res
    }).catch(async () => (await caches.match('/')) || (await caches.match('/static/offline.html'))))
    return
  }
  // static assets: cache first (ignoring ?v=), then network
  event.respondWith(caches.match(req, { ignoreSearch: true }).then((hit) => hit || fetch(req).then((res) => {
    if (res.ok && (url.pathname.startsWith('/static/') || url.pathname.startsWith('/data/'))) {
      const copy = res.clone()
      caches.open(CACHE).then((c) => c.put(req, copy))
    }
    return res
  })))
})
