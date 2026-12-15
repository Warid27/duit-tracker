/* duit. service worker: offline app shell + last-seen data.
 *
 * - App shell (index.html, hashed /assets, icons): precached on install,
 *   served cache-first. A new build changes VERSION, so the new worker
 *   installs, takes over and drops the old caches.
 * - Page navigations: network first, cached shell when offline.
 * - GET /api/*: network first, last good answer when offline, so balances,
 *   the book and reports still open read-only. Cleared on logout.
 * - Writes (POST/PATCH/DELETE) are never cached; the app queues new
 *   transactions itself while offline.
 */
const VERSION = '__SW_VERSION__'
const SHELL = `duit-shell-${VERSION}`
const API = 'duit-api-v1'
const STATIC_EXTRA = [
  '/',
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/favicon.svg',
]
const NO_CACHE_API = [
  '/api/export',
  '/api/ai/parse',
  '/api/ai/receipt',
  '/api/auth/login',
  '/api/auth/logout',
]

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL)
      const res = await fetch('/', { cache: 'no-store' })
      const html = await res.clone().text()
      const assets = Array.from(html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g), (m) => m[1])
      // Body text fonts (latin subset) live in the CSS, not the HTML.
      const fonts = []
      for (const css of assets.filter((a) => a.endsWith('.css'))) {
        const text = await (await fetch(css)).text()
        for (const m of text.matchAll(/url\((\/assets\/[^)]*-latin-wght-normal[^)]*\.woff2)\)/g))
          fonts.push(m[1])
      }
      assets.push(...fonts)
      await cache.put('/', res)
      await cache.addAll([...new Set([...assets, ...STATIC_EXTRA.filter((u) => u !== '/')])])
      await self.skipWaiting()
    })(),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys()
      await Promise.all(
        keys.filter((k) => k.startsWith('duit-shell-') && k !== SHELL).map((k) => caches.delete(k)),
      )
      await self.clients.claim()
    })(),
  )
})

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'clear-api-cache') {
    event.waitUntil(caches.delete(API))
  }
})

function offlineJson() {
  return new Response(
    JSON.stringify({ error: { code: 'OFFLINE', message: 'Sedang offline. Data ini belum pernah dibuka.' } }),
    {
      status: 503,
      headers: { 'Content-Type': 'application/json' },
    },
  )
}

async function apiNetworkFirst(request) {
  const cache = await caches.open(API)
  try {
    const res = await fetch(request)
    if (res.ok) await cache.put(request, res.clone())
    else if (res.status === 401) await caches.delete(API)
    return res
  } catch {
    const hit = await cache.match(request)
    return hit || offlineJson()
  }
}

async function shellCacheFirst(request) {
  const cache = await caches.open(SHELL)
  const hit = await cache.match(request)
  if (hit) return hit
  const res = await fetch(request)
  if (res.ok) await cache.put(request, res.clone())
  return res
}

async function navigation(request) {
  try {
    const res = await fetch(request)
    if (res.ok) {
      const cache = await caches.open(SHELL)
      await cache.put('/', res.clone())
    }
    return res
  } catch {
    const cache = await caches.open(SHELL)
    return (await cache.match('/')) || Response.error()
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return

  if (url.pathname.startsWith('/api/')) {
    if (NO_CACHE_API.some((p) => url.pathname.startsWith(p))) return
    event.respondWith(apiNetworkFirst(request))
    return
  }
  if (request.mode === 'navigate') {
    event.respondWith(navigation(request))
    return
  }
  if (
    url.pathname.startsWith('/assets/') ||
    url.pathname.startsWith('/icons/') ||
    url.pathname === '/manifest.webmanifest'
  ) {
    event.respondWith(shellCacheFirst(request))
  }
})
