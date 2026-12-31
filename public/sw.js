// Offline shell: same-origin GETs are served from cache when the network fails.
// Firestore/Auth calls are cross-origin and never touched here.
const BUILD = '__BUILD__'
const CACHE = `passbook-${BUILD}`
const ASSETS = [/*ASSETS*/]

self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then(c => c.addAll(['./', ...ASSETS]))) })
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())
))

self.addEventListener('fetch', e => {
  const r = e.request
  if (r.method !== 'GET' || new URL(r.url).origin !== location.origin) return
  const hashed = /\/assets\//.test(r.url)
  e.respondWith((async () => {
    const c = await caches.open(CACHE)
    if (hashed) { const hit = await c.match(r); if (hit) return hit }
    try {
      const res = await fetch(r)
      if (res.ok) c.put(r.mode === 'navigate' ? './' : r, res.clone())
      return res
    } catch {
      return (await c.match(r.mode === 'navigate' ? './' : r)) || Response.error()
    }
  })())
})
