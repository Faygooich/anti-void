// Anti-void's service worker. Its one job: while Amvera restarts the server for a new version,
// its proxy answers every page with its own "503 Service Unavailable". Opening the site then shows
// our "update loading" page instead (kept here from an earlier visit), which opens the game by
// itself once the server is back. Nothing else is cached or changed.
const CACHE = 'anti-void-updating-v1';
const PAGE = '/updating.html';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.add(new Request(PAGE, { cache: 'reload' })))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('anti-void-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

/** The server restarting, or no answer at all: 502/503/504 from the proxy, or a network error. */
const DOWN = new Set([502, 503, 504]);

async function updating(fallback) {
  const cached = await caches.match(PAGE);
  if (!cached) return fallback ?? Response.error();
  return new Response(await cached.text(), {
    status: 503,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Retry-After': '10' },
  });
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  // Only opening a page; the game's own requests handle a lost server themselves.
  if (req.mode !== 'navigate' || req.method !== 'GET') return;
  event.respondWith(
    fetch(req).then(
      (res) => (DOWN.has(res.status) ? updating(res) : res),
      () => updating(),
    ),
  );
});

// ── The admin's notifications as pushes («Присылать уведомления на устройство», server/push.ts) ──
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : '' };
  }
  event.waitUntil(
    Promise.all([
      self.registration.showNotification(data.title || 'Анти-пустота', {
        body: data.body || '',
        icon: '/favicon.png',
        tag: data.id || undefined,
        data: { id: data.id || null },
      }),
      // An open tab of the game takes the new one into its list at once.
      self.clients
        .matchAll({ type: 'window', includeUncontrolled: true })
        .then((wins) => wins.forEach((w) => w.postMessage({ type: 'anti-void:notice-new', id: data.id || null }))),
    ]),
  );
});

// A click opens the site with the list of notifications open; a tab of the game already open is
// brought up instead (and opens the list only if it is on the home screen, a room is not left).
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const win = wins.find((w) => new URL(w.url).origin === self.location.origin);
      if (win) {
        await win.focus().catch(() => undefined);
        win.postMessage({ type: 'anti-void:notices-open' });
        return;
      }
      await self.clients.openWindow('/?notices=open');
    })(),
  );
});
