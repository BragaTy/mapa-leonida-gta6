// Service worker: deixa o mapa abrir mesmo sem internet (útil no celular ao lado do jogo).
// - Página, scripts e dados: tenta a rede primeiro (sempre pega a versão nova) e usa o cache se estiver offline.
// - Tiles, fotos, ícones, animais, fontes e bibliotecas: cache primeiro (guardados quando abertos).
const VERSION = 'v9';
const SHELL = `shell-${VERSION}`;
const STATIC = 'static-v2';
const TILES = 'tiles-v2';
const MAX_TILES = 3000;

const PRECACHE = [
  './', 'index.html', 'css/style.css', 'manifest.webmanifest', 'icons/icon.svg',
  'js/app.js', 'js/cem.js', 'js/platina.js', 'js/geo.js', 'js/store.js', 'js/data.js', 'js/basemap.js', 'js/icons.js',
  'js/route/client.js', 'js/route/worker.js', 'js/route/tsp.js', 'js/route/roadgraph.js',
  'data/collectibles.json', 'data/veiculos.json', 'data/trofeus.json', 'data/descricoes.json', 'data/districts.json', 'data/basemap.json', 'tiles/tiles.json',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(PRECACHE).catch(() => {})).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (![SHELL, STATIC, TILES].includes(k)) await caches.delete(k);
    await self.clients.claim();
  })());
});

async function trimTiles() {
  const c = await caches.open(TILES);
  const keys = await c.keys();
  for (let i = 0; i < keys.length - MAX_TILES; i++) await c.delete(keys[i]);
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  const path = url.pathname;

  if (/\/tiles\/\d+\/\d+\/\d+\.(jpg|png|webp)$/.test(path) || /\/(vendor|fonts|icons|fotos|img\/blips|data\/fauna)\//.test(path)) {
    const cacheName = path.includes('/tiles/') ? TILES : STATIC;
    e.respondWith((async () => {
      const c = await caches.open(cacheName);
      const hit = await c.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) { c.put(req, res.clone()); if (cacheName === TILES && Math.random() < 0.02) trimTiles(); }
      return res;
    })());
    return;
  }

  e.respondWith((async () => {
    try {
      // 'no-cache': sempre confere com o servidor (o GitHub Pages deixa o navegador
      // guardar os arquivos por 10 min, o que fazia a versão antiga continuar aparecendo)
      const res = await fetch(new Request(req, { cache: 'no-cache' }));
      if (res.ok) (await caches.open(SHELL)).put(req, res.clone());
      return res;
    } catch {
      const hit = await caches.match(req, { ignoreSearch: true });
      if (hit) return hit;
      if (req.mode === 'navigate') return (await caches.match('index.html')) || Response.error();
      return Response.error();
    }
  })());
});
