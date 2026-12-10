// 교실 서랍 서비스워커 — 인터넷이 잠깐 끊겨도 마지막 화면을 보여줌
// 항상 최신 파일을 먼저 받아오고(네트워크 우선), 실패할 때만 저장본을 씀
// (Firebase 같은 다른 사이트 요청은 건드리지 않음)
const CACHE = 'classdrawer-v4';
const SHELL = ['./', './index.html', './js/backend.js', './js/apps.js', './js/firebase-config.js', './apps/settings.js', './apps/list.json', './apps/classdrawer.js', './manifest.webmanifest', './pwa/icon-192.png', './pwa/icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).catch(() => {}));
  self.skipWaiting();
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  // cache:'no-cache' → 깃허브 Pages의 10분 캐시를 건너뛰고 바뀌었는지 꼭 확인
  const fresh = req.mode === 'navigate'
    ? fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' })
        .then(r => r.redirected ? Response.redirect(r.url, 302) : r)
    : fetch(req, { cache: 'no-cache' });
  e.respondWith(
    fresh.then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || caches.match('./index.html')))
  );
});
