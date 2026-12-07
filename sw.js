// ==========================================
// SERVICE WORKER – háttérben érkező értesítések (Web Push) és kattintáskezelés
// A szerver üres push-üzenetet küld; ilyenkor innen kérjük le a tényleges tartalmat.
// ==========================================
'use strict';
const CFG_CACHE = 'fp-config';
const cfgUrl = () => new URL('__cfg', self.registration.scope).href;

const getCfg = async () => {
  try { const c = await caches.open(CFG_CACHE); const r = await c.match(cfgUrl()); return r ? await r.json() : null; }
  catch (e) { return null; }
};
const setCfg = async (cfg) => { const c = await caches.open(CFG_CACHE); await c.put(cfgUrl(), new Response(JSON.stringify(cfg))); };

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('message', (e) => {
  const d = e.data || {};
  if (d.type === 'config') e.waitUntil(setCfg(d.cfg));
});

const show = (n) => self.registration.showNotification(n.title || 'FitnessProgress', {
  body: n.body || '',
  tag: n.id || undefined,
  renotify: !!n.id,
  badge: n.badge || undefined,
  data: { url: n.url || 'index.html' },
  vibrate: [120, 60, 120]
});

self.addEventListener('push', (e) => {
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (wins.some(w => w.visibilityState === 'visible' && w.focused)) return;   // az oldal maga mutatja
    let items = [];
    const cfg = await getCfg();
    if (cfg && cfg.base) {
      try {
        const r = await fetch(`${cfg.base}/api/push/pending?sub=${encodeURIComponent(cfg.sub)}&secret=${encodeURIComponent(cfg.secret)}`);
        if (r.ok) items = (await r.json()).items || [];
      } catch (err) { /* offline */ }
    }
    if (!items.length) items = [{ title: 'FitnessProgress', body: 'Új értesítésed érkezett.', url: 'index.html' }];
    await Promise.all(items.slice(-3).map(show));
  })());
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const target = new URL((e.notification.data && e.notification.data.url) || 'index.html', self.registration.scope).href;
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const w of wins) {
      if ('focus' in w) { await w.focus(); if ('navigate' in w && w.url !== target) { try { await w.navigate(target); } catch (err) { /* nem kritikus */ } } return; }
    }
    await self.clients.openWindow(target);
  })());
});
