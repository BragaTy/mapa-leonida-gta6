// Mapa de Colecionáveis GTA VI — por Matheus Braga (BragaTy). Licença MIT.
import * as maplibregl from '../vendor/maplibre-gl/maplibre-gl.mjs';
import { toLngLat, fromLngLat, METRES_PER_PX_Z0, BOUNDS, INITIAL, boundsLngLat, formatDistance, formatDuration } from './geo.js';
import { state, hadSaved, update, save, exportProgress, parseBackup, applyBackup, resetProgress, APP_ID } from './store.js';
import { db, loadData, loadLazy, loadFauna, keyOf, displayName, search, norm } from './data.js';
import { loadBasemap, addBasemap, applyBasemap } from './basemap.js';
import { categoryIcon, blipIcon, loadImage, checkIcon, pickIcon, numberBadge, labelImage, arrowIcon, toImageData, PR } from './icons.js';
import { CEM } from './cem.js';
import { planPlatinum, CARD_SETS_NEEDED } from './platina.js';
import { planRoute, computeLegs, cancelRoute, STOP_OVERHEAD, MAX_ROUTE, estimateSeconds } from './route/client.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nf = (n) => n.toLocaleString('pt-BR');
// "1 item", "2 itens"
const nItens = (n) => `${nf(n)} ${n === 1 ? 'item' : 'itens'}`;
const isMobile = () => matchMedia('(max-width: 760px)').matches;
const GTAVIMAP_URL = 'https://jeanropke.github.io/GTAVIMap/';

let map, popup, playerMarker, hasTiles = false;
let features = [];            // features dos itens (GeoJSON)
let selectedId = null;
let routeLegs = null;         // geometria dos trechos (não é salva)
let following = false;
let picking = false;
let choosing = false;          // modo "escolher no mapa": toque no ícone põe/tira da minha lista
let routeJob = 0;
let picks = new Set(state.picks || []);   // minha lista (chaves dos itens)
const listMode = () => state.routeOpts.source === 'list';

// ---------------------------------------------------------------------------
// utilidades de estado
// ---------------------------------------------------------------------------
const isCollected = (it) => !!state.collected[keyOf(it)];
// platina enxuta: itens que sobram (ex.: os 25 flamingos além dos 100 pedidos)
let platSkip = new Set(state.platSkip || []);

function visibleSet() {
  if (!state.visibleCats) return new Set(groupCats('collectible_cards'));
  const out = new Set();
  // ids de versões antigas do mapa são convertidos para os novos
  for (const id of state.visibleCats) {
    if (db.catById.has(id)) out.add(id);
    else for (const n of db.legacy[id] || []) out.add(n);
  }
  return out;
}
function setVisible(set, { keepPlat = false } = {}) {
  const wasStale = routeStale;
  // mexeu nos filtros: sai da platina enxuta e volta a mostrar tudo das categorias
  if (!keepPlat && platSkip.size) { platSkip = new Set(); update({ platSkip: [] }); refreshItemSource(); }
  update({ visibleCats: [...set] });
  applyFilters();
  renderCategories();
  updateRouteTarget();
  maybeToastStale(wasStale);
}

// a rota calculada não muda sozinha: avisa uma vez quando a seleção a deixa diferente
function maybeToastStale(wasStale) {
  if (!routeStale || wasStale || choosing) return;
  toast('A rota calculada não inclui essa mudança.', { action: { label: 'Recalcular', fn: () => { showTab('rota'); openPanel(); recalcRoute(); } }, timeout: 6000 });
}

const groupCats = (gid) => (db.groupById.get(gid)?.cats || []).map((c) => c.id);
const KIND = {
  col: { on: 'coletado', off: 'Marcar como coletado' },
  done: { on: 'feito', off: 'Marcar como feito' },
  seen: { on: 'visitado', off: 'Marcar como visitado' },
};
const kindOf = (it) => KIND[db.catById.get(it.c)?.kind || 'col'];

// blips do jogo (img/blips/<nome>.png), carregados no início
const blips = new Map();
function catCanvas(cat, iconName = cat.icon, size = 24, ratio = PR) {
  const img = iconName && blips.get(iconName);
  return img ? blipIcon(img, cat.color, size + 2, ratio) : categoryIcon('circle', cat.color, size, ratio);
}
const iconUrlCache = new Map();
function iconURL(catId) {
  if (!iconUrlCache.has(catId)) iconUrlCache.set(catId, catCanvas(db.catById.get(catId), undefined, 24, 2).toDataURL());
  return iconUrlCache.get(catId);
}

function toast(msg, { action, timeout = 3800 } = {}) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.innerHTML = `<span>${msg}</span>`;
  if (action) {
    const b = document.createElement('button');
    b.className = 'link'; b.type = 'button'; b.textContent = action.label;
    b.onclick = () => { action.fn(); close(); };
    el.append(b);
  }
  $('#toasts').append(el);
  const close = () => { el.classList.add('out'); setTimeout(() => el.remove(), 220); };
  setTimeout(close, timeout);
  return close;
}

function confirmDialog(title, text, buttons) {
  return new Promise((resolve) => {
    const dlg = $('#confirm');
    $('#confirm-title').textContent = title;
    $('#confirm-text').textContent = text;
    const box = $('#confirm-actions');
    box.innerHTML = '';
    for (const b of buttons) {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'btn ' + (b.cls || '');
      el.textContent = b.label;
      el.onclick = () => { resolve(b.value); dlg.close(); };
      box.append(el);
    }
    dlg.onclose = () => resolve(null);
    dlg.showModal();
  });
}

function download(name, text, type = 'application/json') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

// ---------------------------------------------------------------------------
// inicialização
// ---------------------------------------------------------------------------
async function init() {
  document.documentElement.dataset.theme = state.theme;
  const loader = document.createElement('div');
  loader.className = 'loading-screen';
  loader.innerHTML = '<div class="spinner" role="status" aria-label="Carregando"></div>';
  document.body.append(loader);

  const fontReady = Promise.race([
    document.fonts?.load('700 13px "Barlow Condensed"').catch(() => {}),
    new Promise((r) => setTimeout(r, 1500)),
  ]);
  let basemap;
  try {
    [, basemap] = await Promise.all([loadData('./'), loadBasemap('./'), fontReady]);
  } catch (err) {
    loader.innerHTML = `<p style="max-width:420px;text-align:center">Não foi possível carregar os dados do mapa.<br><small>${esc(err.message)}</small><br><br>Se abriu o arquivo direto do disco, rode um servidor local (veja o README).</p>`;
    throw err;
  }
  // Quem abre o site pela primeira vez começa do zero. O progresso do BragaTy
  // (meu-progresso.json) só entra num navegador novo abrindo o site com ?meu no fim do
  // endereço, e só se esse navegador ainda não tiver nada salvo.
  const params = new URLSearchParams(location.search);
  const wantMine = params.has('meu');
  if (wantMine) {
    params.delete('meu');
    history.replaceState(null, '', location.pathname + (params.size ? `?${params}` : '') + location.hash);
  }
  if (wantMine && !hadSaved) {
    try {
      const r = await fetch('meu-progresso.json', { cache: 'no-cache' });
      if (r.ok) {
        const b = parseBackup(await r.text());
        // o fundo do mapa fica o padrão (mapa do jogo, com prédios), não o do backup
        if (b.settings) delete b.settings.basemap;
        applyBackup(b, 'replace');
        picks = new Set(state.picks || []);
      }
    } catch { /* sem arquivo: começa do zero */ }
  }
  await Promise.all(db.icons.map(async (n) => {
    const img = await loadImage(`img/blips/${n}.png`);
    if (img) blips.set(n, img);
  }));
  hasTiles = !!basemap.tiles;
  $('#data-version').textContent = db.version;

  map = new maplibregl.Map({
    container: 'map',
    style: { version: 8, sources: {}, layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#48869b' } }] },
    bounds: boundsLngLat(INITIAL),
    fitBoundsOptions: { padding: { top: 20, bottom: 20, left: isMobile() ? 10 : 400, right: 60 } },
    maxBounds: boundsLngLat(BOUNDS),
    minZoom: 9,
    maxZoom: 18.5,
    dragRotate: false,
    pitchWithRotate: false,
    touchPitch: false,
    renderWorldCopies: false,
    attributionControl: false,
    locale: {
      'AttributionControl.ToggleAttribution': 'Mostrar/ocultar créditos',
      'NavigationControl.ZoomIn': 'Aproximar',
      'NavigationControl.ZoomOut': 'Afastar',
    },
  });
  map.touchZoomRotate.disableRotation();
  map.keyboard.disableRotation();
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right');
  map.addControl(new maplibregl.AttributionControl({
    compact: true,
    customAttribution: `Locais: <a href="${GTAVIMAP_URL}" target="_blank" rel="noopener">GTAVIMap</a> (jeanropke) · App: BragaTy`,
  }), 'bottom-right');
  map.on('error', (e) => {
    // tiles que não existem (mar aberto) geram 404: pode ignorar
    if (e?.sourceId === 'game-tiles') return;
    console.warn(e?.error || e);
  });

  await new Promise((r) => map.once('load', r));
  addBasemap(map, basemap);
  addImages();
  addDistrictLayers();
  addRouteLayers();
  addItemLayers();
  applyTheme(false);
  setupMapEvents();
  setupUI();
  setupCem();
  updatePadding();
  renderAll();
  restorePlayer();
  restoreRoute();
  openFromUrl();
  updateScale();
  setupFauna();
  setupTrophies();
  receiveFromHash(); // link do QR code: #p=…
  // os pontos dos veículos chegam depois, sem travar a abertura do mapa
  lazyReady = loadLazy('./').then((loaded) => {
    if (!loaded) return;
    features = makeFeatures();
    refreshItemSource();
    renderCounts();
    updateRouteTarget();
  }).catch((e) => console.warn('veículos', e));
  loader.classList.add('out');
  setTimeout(() => loader.remove(), 500);
  // no celular a faixa de créditos começa recolhida (fica no botão "i" e em "Sobre e créditos")
  if (isMobile()) {
    const attrib = document.querySelector('.maplibregl-ctrl-attrib');
    attrib?.classList.remove('maplibregl-compact-show');
    attrib?.removeAttribute('open');
  }

  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

// ---------------------------------------------------------------------------
// camadas do mapa
// ---------------------------------------------------------------------------
function addImages() {
  for (const cat of db.categories) map.addImage(`cat:${cat.id}`, toImageData(catCanvas(cat)), { pixelRatio: PR });
  map.addImage('chk', toImageData(checkIcon()), { pixelRatio: PR });
  map.addImage('pin', toImageData(pickIcon()), { pixelRatio: PR });
  map.addImage('arrow', toImageData(arrowIcon()), { pixelRatio: PR });
  // imagens geradas sob demanda (números da rota e nomes dos bairros)
  const resolve = (id) => {
    if (map.hasImage(id)) return;
    let m = /^n:(\d+):([pcd])$/.exec(id);
    if (m) { map.addImage(id, toImageData(numberBadge(Number(m[1]), m[2])), { pixelRatio: PR }); return; }
    m = /^ic:([^:]+):(.+)$/.exec(id); // item com ícone próprio (ex.: sorveteria)
    if (m && db.catById.has(m[1])) { map.addImage(id, toImageData(catCanvas(db.catById.get(m[1]), m[2])), { pixelRatio: PR }); return; }
    m = /^lbl:(\w+):(\w+):(.+)$/.exec(id);
    if (m) map.addImage(id, toImageData(labelImage(m[3], m[1], m[2])), { pixelRatio: PR });
  };
  if (typeof map.setMissingStyleImageResolver === 'function') map.setMissingStyleImageResolver(resolve);
  else map.on('styleimagemissing', ({ id }) => resolve(id));
}

function labelVariant() {
  return state.basemap === 'vector' && state.theme === 'light' ? 'onLight' : 'onDark';
}

function addDistrictLayers() {
  map.addSource('districts', {
    type: 'geojson',
    data: {
      type: 'FeatureCollection',
      features: db.districts.filter((d) => d.name !== 'Leonida').map((d) => ({
        type: 'Feature', properties: { name: d.name, imp: d.imp }, geometry: { type: 'Point', coordinates: toLngLat(d.x, d.y) },
      })),
    },
  });
  const defs = [
    ['lbl-local', 'local', 12.4, 24],
    ['lbl-regional', 'regional', 10.8, 13.6],
    ['lbl-major', 'major', 9, 12],
  ];
  for (const [id, imp, minzoom, maxzoom] of defs) {
    map.addLayer({
      id, type: 'symbol', source: 'districts', minzoom, maxzoom,
      filter: ['==', ['get', 'imp'], imp],
      layout: {
        'icon-image': ['concat', 'lbl:', ['get', 'imp'], ':', labelVariant(), ':', ['get', 'name']],
        'icon-allow-overlap': false,
        'icon-padding': 4,
        visibility: state.labels ? 'visible' : 'none',
      },
      paint: { 'icon-opacity': imp === 'local' ? 0.85 : 0.95 },
    });
  }
}

function addRouteLayers() {
  map.addSource('route', { type: 'geojson', data: emptyFC() });
  map.addSource('route-stops', { type: 'geojson', data: emptyFC() });
  const width = (base) => ['interpolate', ['exponential', 1.5], ['zoom'], 9, base * 0.45, 13, base, 17, base * 2.2];
  map.addLayer({
    id: 'route-glow', type: 'line', source: 'route', filter: ['==', ['get', 'st'], 'c'],
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#ff4fa3', 'line-width': width(13), 'line-blur': 6, 'line-opacity': 0.7 },
  });
  map.addLayer({
    id: 'route-casing', type: 'line', source: 'route',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': 'rgba(12,6,24,.6)', 'line-width': width(6.5) },
  });
  const color = ['case', ['==', ['get', 'st'], 'd'], '#9a96a6',
    ['interpolate', ['linear'], ['get', 't'], 0, '#ff3d9a', 0.5, '#ff7a59', 1, '#ffc145']];
  map.addLayer({
    id: 'route-line', type: 'line', source: 'route', filter: ['==', ['get', 'direct'], 0],
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': color, 'line-width': width(3.6), 'line-opacity': ['case', ['==', ['get', 'st'], 'd'], 0.55, 1] },
  });
  map.addLayer({
    id: 'route-line-direct', type: 'line', source: 'route', filter: ['==', ['get', 'direct'], 1],
    layout: { 'line-cap': 'butt', 'line-join': 'round' },
    paint: { 'line-color': color, 'line-width': width(3.2), 'line-dasharray': [1.4, 1.1], 'line-opacity': ['case', ['==', ['get', 'st'], 'd'], 0.55, 1] },
  });
  map.addLayer({
    id: 'route-arrows', type: 'symbol', source: 'route', minzoom: 11.5, filter: ['!=', ['get', 'st'], 'd'],
    layout: {
      'symbol-placement': 'line', 'symbol-spacing': 80, 'icon-image': 'arrow',
      'icon-size': ['interpolate', ['linear'], ['zoom'], 11.5, 0.7, 16, 1.1],
      'icon-allow-overlap': true, 'icon-ignore-placement': true, 'icon-rotation-alignment': 'map',
    },
  });
}

function addItemLayers() {
  features = makeFeatures();
  map.addSource('items', { type: 'geojson', data: { type: 'FeatureCollection', features } });
  map.addLayer({
    id: 'items', type: 'symbol', source: 'items',
    layout: {
      'icon-image': ['get', 'icon'],
      'icon-size': iconSizeExpr(),
      'icon-allow-overlap': true,
      'icon-ignore-placement': true,
      'symbol-sort-key': ['-', 1, ['get', 'col']],
    },
    paint: { 'icon-opacity': ['case', ['==', ['get', 'col'], 1], 0.42, 1] },
  });
  map.addLayer({
    id: 'items-check', type: 'symbol', source: 'items', minzoom: 11,
    filter: ['==', ['get', 'col'], 1],
    layout: {
      'icon-image': 'chk', 'icon-allow-overlap': true, 'icon-ignore-placement': true,
      'icon-offset': [9, -9], 'icon-size': ['interpolate', ['linear'], ['zoom'], 11, 0.75, 15, 1],
    },
  });
  map.addLayer({
    id: 'items-pick', type: 'symbol', source: 'items', minzoom: 10,
    filter: ['==', ['get', 'pk'], 1],
    layout: {
      'icon-image': 'pin', 'icon-allow-overlap': true, 'icon-ignore-placement': true,
      'icon-offset': [-9, -9], 'icon-size': ['interpolate', ['linear'], ['zoom'], 10, 0.7, 15, 1],
    },
  });
  map.addLayer({
    id: 'items-sel', type: 'circle', source: 'items', filter: ['==', ['get', 'id'], ''],
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, 10, 15, 17],
      'circle-color': 'rgba(255,79,163,.12)',
      'circle-stroke-color': '#ff4fa3',
      'circle-stroke-width': 3,
    },
  });
  map.addLayer({
    id: 'route-stops', type: 'symbol', source: 'route-stops',
    layout: {
      'icon-image': ['concat', 'n:', ['to-string', ['get', 'n']], ':', ['get', 'st']],
      'icon-anchor': 'bottom-left', 'icon-offset': [6, -6],
      'icon-allow-overlap': false, 'icon-padding': 0,
      'symbol-sort-key': ['get', 'sk'],
      'icon-size': ['interpolate', ['linear'], ['zoom'], 9, 0.8, 13, 1, 17, 1.1],
    },
  });
  map.addLayer({
    id: 'route-stop-cur', type: 'symbol', source: 'route-stops', filter: ['==', ['get', 'st'], 'c'],
    layout: {
      'icon-image': ['concat', 'n:', ['to-string', ['get', 'n']], ':c'],
      'icon-anchor': 'bottom-left', 'icon-offset': [6, -6],
      'icon-allow-overlap': true, 'icon-ignore-placement': true, 'icon-size': 1.15,
    },
  });
  applyFilters();
}

function makeFeatures() {
  return db.items.map((it, i) => ({
    type: 'Feature', id: i,
    properties: { id: it.id, cat: it.c, icon: it.i ? `ic:${it.c}:${it.i}` : `cat:${it.c}`, col: isCollected(it) ? 1 : 0, pk: picks.has(keyOf(it)) ? 1 : 0, ps: platSkip.has(keyOf(it)) ? 1 : 0 },
    geometry: { type: 'Point', coordinates: toLngLat(it.x, it.y) },
  }));
}

function iconSizeExpr() {
  const s = state.iconScale || 1;
  return ['interpolate', ['linear'], ['zoom'], 9, 0.52 * s, 12, 0.78 * s, 15, 1 * s, 18, 1.15 * s];
}

const emptyFC = () => ({ type: 'FeatureCollection', features: [] });

function applyFilters() {
  const vis = [...visibleSet()];
  let byCat = ['in', ['get', 'cat'], ['literal', vis]];
  if (platSkip.size) byCat = ['all', byCat, ['!=', ['get', 'ps'], 1]];
  const list = listMode();
  // no modo "minha lista", os itens escolhidos aparecem mesmo com a categoria escondida
  const f = ['all', list ? ['any', byCat, ['==', ['get', 'pk'], 1]] : byCat];
  if (state.hideCollected) f.push(['==', ['get', 'col'], 0]);
  map.setFilter('items', f);
  map.setFilter('items-check', [...f, ['==', ['get', 'col'], 1]]);
  map.setFilter('items-pick', list || choosing ? [...f, ['==', ['get', 'pk'], 1]] : ['==', ['get', 'pk'], 2]);
  // no modo lista, o que não está na lista fica mais apagado
  map.setPaintProperty('items', 'icon-opacity', ['case', ['==', ['get', 'col'], 1], 0.42, list && !choosing ? ['case', ['==', ['get', 'pk'], 1], 1, 0.5] : 1]);
  map.setFilter('route-stops', state.hideCollected ? ['!=', ['get', 'st'], 'd'] : null);
}

function refreshItemSource() {
  for (const f of features) {
    const it = db.itemById.get(f.properties.id);
    f.properties.col = isCollected(it) ? 1 : 0;
    f.properties.pk = picks.has(keyOf(it)) ? 1 : 0;
    f.properties.ps = platSkip.has(keyOf(it)) ? 1 : 0;
  }
  map.getSource('items').setData({ type: 'FeatureCollection', features });
}

function applyTheme(animate = true) {
  document.documentElement.dataset.theme = state.theme;
  $('meta[name="theme-color"]').content = state.theme === 'light' ? '#f4f1f8' : '#120e1c';
  applyBasemap(map, state.basemap, state.theme, hasTiles);
  const v = labelVariant();
  for (const id of ['lbl-local', 'lbl-regional', 'lbl-major']) {
    map.setLayoutProperty(id, 'icon-image', ['concat', 'lbl:', ['get', 'imp'], ':', v, ':', ['get', 'name']]);
    map.setLayoutProperty(id, 'visibility', state.labels ? 'visible' : 'none');
  }
  setSeg('#opt-theme', state.theme);
  setSeg('#opt-basemap', state.basemap);
  if (animate) document.documentElement.animate?.([{ opacity: 0.92 }, { opacity: 1 }], { duration: 200 });
}

// ---------------------------------------------------------------------------
// eventos do mapa
// ---------------------------------------------------------------------------
// item sob o ponto; maxDist (px) exige que o clique caia perto do centro do ícone
function itemAt(point, pad = 8, maxDist = Infinity) {
  const box = [[point.x - pad, point.y - pad], [point.x + pad, point.y + pad]];
  const hits = map.queryRenderedFeatures(box, { layers: ['items'] });
  if (!hits.length) return null;
  // o mais próximo do clique
  let best = null, bd = Infinity;
  for (const h of hits) {
    const p = map.project(h.geometry.coordinates);
    const d = (p.x - point.x) ** 2 + (p.y - point.y) ** 2;
    if (d < bd) { bd = d; best = h; }
  }
  if (bd > maxDist * maxDist) return null;
  return db.itemById.get(best.properties.id) || null;
}

function setupMapEvents() {
  map.on('click', (e) => {
    hideCtx();
    if (picking) {
      const [x, y] = fromLngLat(e.lngLat.lng, e.lngLat.lat);
      stopPicking();
      setPlayer({ x, y });
      toast('Sua posição foi marcada. Arraste o ponto azul para ajustar.');
      return;
    }
    const it = itemAt(e.point, e.originalEvent?.pointerType === 'touch' ? 14 : 8);
    if (choosing) { if (it) togglePick(it); return; }
    if (it) openItem(it.id);
  });
  map.on('contextmenu', (e) => {
    e.preventDefault();
    // marcar com o botão direito só vale em cima do ícone (folga pequena), para não marcar sem querer
    const onIcon = !isMobile() && itemAt(e.point, 0, 10 * (state.iconScale || 1));
    if (onIcon) { toggleCollected(onIcon); return; }
    showCtx(e.point, e.lngLat, itemAt(e.point));
  });
  let raf = 0;
  map.on('mousemove', (e) => {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      map.getCanvas().style.cursor = picking ? 'crosshair' : itemAt(e.point) ? 'pointer' : '';
    });
  });
  map.on('zoom', updateScale);
  map.on('movestart', hideCtx);

  // toque longo = menu de contexto
  const el = map.getCanvasContainer();
  let lp = null;
  el.addEventListener('touchstart', (ev) => {
    if (ev.touches.length !== 1) { lp && clearTimeout(lp.t); lp = null; return; }
    const t = ev.touches[0], r = el.getBoundingClientRect();
    const pt = { x: t.clientX - r.left, y: t.clientY - r.top };
    lp = { pt, t: setTimeout(() => {
      const it = itemAt(pt, 14);
      showCtx(pt, map.unproject([pt.x, pt.y]), it);
      lp = null;
    }, 550) };
  }, { passive: true });
  const cancelLp = (ev) => {
    if (!lp) return;
    if (ev.type === 'touchmove') {
      const t = ev.touches[0], r = el.getBoundingClientRect();
      if (Math.hypot(t.clientX - r.left - lp.pt.x, t.clientY - r.top - lp.pt.y) < 10) return;
    }
    clearTimeout(lp.t); lp = null;
  };
  el.addEventListener('touchmove', cancelLp, { passive: true });
  el.addEventListener('touchend', cancelLp);
  el.addEventListener('touchcancel', cancelLp);
}

function updateScale() {
  const mpp = METRES_PER_PX_Z0 / 2 ** map.getZoom(); // metros por pixel (veja geo.js)
  const target = 110 * mpp;
  const steps = [5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000];
  let v = steps[0];
  for (const s of steps) if (s <= target) v = s;
  $('#scale i').style.width = `${v / mpp}px`;
  $('#scale span').textContent = formatDistance(v);
}

function updatePadding() {
  if (!map) return;
  const mobile = isMobile();
  // altura real do HUD (fica menor no celular); os botões do mapa sobem junto
  const h = following ? $('#hud').offsetHeight || 170 : 0;
  document.documentElement.style.setProperty('--hud-h', `${h}px`);
  const hud = following ? h + (mobile ? 30 : 50) : 0;
  map.setPadding({ left: mobile ? 0 : 392, right: mobile ? 0 : 56, top: 0, bottom: hud });
}

// ---------------------------------------------------------------------------
// popup do item
// ---------------------------------------------------------------------------
function routeIndexOf(id) {
  return state.route ? state.route.ids.indexOf(id) : -1;
}

function openItem(id, { fly = false } = {}) {
  const it = db.itemById.get(id);
  if (!it) return;
  if (!visibleSet().has(it.c) && !(listMode() && picks.has(keyOf(it)))) {
    const s = visibleSet(); s.add(it.c); setVisible(s);
    toast(`Categoria “${esc(db.catById.get(it.c).name)}” ativada no mapa.`);
  }
  const ll = toLngLat(it.x, it.y);
  if (!popup) {
    // no celular o popup vira uma gaveta presa embaixo da tela (css: .pop-sheet)
    popup = new maplibregl.Popup({ className: 'pop-sheet', closeButton: true, closeOnClick: false, maxWidth: '300px', offset: 16, focusAfterOpen: false });
    popup.on('close', () => { document.body.classList.remove('pop-open'); select(following ? currentStop()?.id ?? null : null); });
  }
  document.body.classList.add('pop-open');
  popup.setLngLat(ll).setDOMContent(popupContent(it)).addTo(map);
  select(id);
  if (isMobile()) {
    // a gaveta cobre a parte de baixo: o item fica no terço de cima da tela
    map.easeTo({ center: ll, offset: [0, -Math.round(window.innerHeight * 0.2)], ...(fly ? { zoom: Math.max(map.getZoom(), 14.5) } : {}), duration: fly ? 700 : 350 });
    if (fly) document.body.classList.remove('panel-open');
  } else if (fly) map.easeTo({ center: ll, zoom: Math.max(map.getZoom(), 14.5), duration: 700 });
}

function select(id) {
  selectedId = id;
  map.setFilter('items-sel', ['==', ['get', 'id'], id || '']);
}

function popupContent(it) {
  const cat = db.catById.get(it.c);
  const done = isCollected(it);
  const k = kindOf(it);
  const alts = (db.itemsByKey.get(keyOf(it)) || []).length;
  const ri = routeIndexOf(it.id);
  const shots = [].concat(it.f || []);
  const el = document.createElement('div');
  el.className = 'pop';
  const alt = it.z > 25 ? ` · altitude ${Math.round(it.z)} m` : it.z < -3 ? ` · <b>debaixo d'água</b>, a ~${Math.round(-it.z)} m de profundidade` : '';
  const src = it.hb
    ? [shots.length ? 'Foto: GTAVIMap' : '', 'descrição: BragaTy'].filter(Boolean).join(' · ')
    : shots.length || it.h || it.d ? 'Foto e texto: GTAVIMap' : '';
  const credit = [src,
    cat.guide ? `guia: ${cat.guide.url ? `<a href="${esc(cat.guide.url)}" target="_blank" rel="noopener">${esc(cat.guide.author)}</a>` : esc(cat.guide.author)}` : ''].filter(Boolean).join(' · ');
  const picked = picks.has(keyOf(it));
  // a dica de onde fica vem logo; o texto do jogo (it.d) vai para "Mais informações" quando já há dica
  const mainText = it.h || it.d;
  const extra = [
    it.h && it.d ? `<p class="pop-desc">${esc(it.d)}</p>` : '',
    cat.note ? `<p class="pop-desc">${esc(cat.note).replace(/\n\n/g, '</p><p class="pop-desc">')}</p>` : '',
    `<div class="pop-sub">x ${Math.round(it.x)}, y ${Math.round(it.y)}${it.z ? `, z ${Math.round(it.z)}` : ''}</div>`,
    credit ? `<div class="pop-credit">${credit}</div>` : '',
    `<div class="pop-links"><a href="${GTAVIMAP_URL}?marker=${encodeURIComponent(it.id)}" target="_blank" rel="noopener">Ver no GTAVIMap ↗</a>
      <button type="button" class="link-plain" data-a="share">Copiar link</button></div>`,
  ].join('');
  el.innerHTML = `
    <div class="pop-scroll">
      <div class="pop-top">
        ${shots.length ? `<button type="button" class="pop-photo" data-a="photo" aria-label="Ampliar a foto"><img src="fotos/${esc(shots[0])}" alt="Foto do local" loading="lazy">${shots.length > 1 ? `<span class="pop-photo-n">${shots.length}</span>` : ''}</button>` : ''}
        <div class="pop-title">
          <div class="pop-cat"><img src="${iconURL(cat.id)}" alt="">${esc(cat.name)}</div>
          <h3>${esc(it.n)}${it.v ? ` <span class="variant">${esc(it.v)}</span>` : ''}</h3>
          <div class="pop-sub">${[it.near ? `perto de <b>${esc(it.near)}</b>` : '', alt.replace(/^ · /, '')].filter(Boolean).join(' · ')}</div>
        </div>
      </div>
      ${it.code ? `<div class="pop-code">Código<b>${esc(it.code)}</b></div>` : ''}
      ${mainText ? `<p class="${it.h ? 'pop-hint' : 'pop-desc'}">${esc(mainText)}</p>` : ''}
      ${alts > 1 ? `<p class="pop-alt">Pode aparecer em ${alts} lugares; pegando em qualquer um, conta.</p>` : ''}
      ${ri >= 0 ? `<p class="pop-route">Parada <b>${ri + 1}</b> de ${state.route.ids.length} da sua rota</p>` : ''}
      ${it.ck ? `<details class="pop-more"><summary>${it.ck.length} provas neste local</summary><ul>${it.ck.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></details>` : ''}
      <details class="pop-more"><summary>Mais informações</summary>${extra}</details>
    </div>
    <div class="pop-actions">
      <button type="button" class="btn ${done ? 'is-done' : 'primary'}" data-a="toggle" title="${done ? 'Desmarcar' : esc(k.off)}">${done ? `✓ ${k.on[0].toUpperCase()}${k.on.slice(1)}` : `✓ ${k === KIND.col ? 'Peguei' : k === KIND.seen ? 'Visitei' : 'Feito'}`}</button>
      <button type="button" class="btn icon ${picked ? 'is-picked' : ''}" data-a="pick" title="${picked ? 'Tirar da minha lista' : 'Pôr na minha lista'}" aria-label="${picked ? 'Tirar da minha lista' : 'Pôr na minha lista'}">${picked ? '★' : '☆'}</button>
      <button type="button" class="btn icon" data-a="here" title="Estou aqui" aria-label="Estou aqui">📍</button>
      <button type="button" class="btn icon" data-a="route" title="Rota daqui" aria-label="Rota daqui">🧭</button>
    </div>`;
  el.querySelector('.pop-photo img')?.addEventListener('error', (ev) => ev.target.closest('.pop-photo').remove());
  el.addEventListener('click', (ev) => {
    const a = ev.target.closest('[data-a]')?.dataset.a;
    if (!a) return;
    if (a === 'photo') openLightbox(shots, 0, displayName(it));
    if (a === 'toggle') {
      // seguindo a rota e é a parada atual: marca e já vai para a próxima
      if (following && currentStop() && keyOf(currentStop()) === keyOf(it) && !isCollected(it)) { popup.remove(); hudDone(); return; }
      toggleCollected(it); popup.setDOMContent(popupContent(it));
    }
    if (a === 'pick') togglePick(it);
    if (a === 'here') { setPlayer({ x: it.x, y: it.y }); toast('Sua posição agora é este item.'); }
    if (a === 'route') { setPlayer({ x: it.x, y: it.y }); setOpt('start', 'player'); showTab('rota'); openPanel(); calculateRoute(); }
    if (a === 'share') {
      const url = new URL(location.href); url.search = `?item=${encodeURIComponent(it.id)}`; url.hash = '';
      navigator.clipboard?.writeText(url.href).then(() => toast('Link copiado.'), () => toast(url.href));
    }
  });
  return el;
}

// ---------------------------------------------------------------------------
// coletados
// ---------------------------------------------------------------------------
function setCollected(it, value, { undo = true } = {}) {
  const k = keyOf(it);
  const before = !!state.collected[k];
  if (before === value) return;
  const collected = { ...state.collected };
  if (value) collected[k] = Date.now(); else delete collected[k];
  update({ collected });
  afterCollectedChange();
  if (undo) {
    toast(value ? `✓ <b>${esc(displayName(it))}</b> ${kindOf(it).on}` : `${esc(displayName(it))} desmarcado`, {
      action: { label: 'Desfazer', fn: () => setCollected(it, before, { undo: false }) },
    });
  }
}
const toggleCollected = (it) => setCollected(it, !isCollected(it));

function afterCollectedChange() {
  refreshItemSource();
  renderCounts();
  updateRouteTarget();
  if (state.route) { renderRouteOnMap(); renderRouteList(); renderRouteStats(); }
  if (following) renderHud();
  if (popup?.isOpen() && selectedId) popup.setDOMContent(popupContent(db.itemById.get(selectedId)));
  if (!$('#search-results').hidden) renderSearchResults();
}

// ---------------------------------------------------------------------------
// posição do jogador
// ---------------------------------------------------------------------------
function setPlayer(p) {
  update({ player: p ? { x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 } : null });
  restorePlayer();
  updatePlayerUI();
  if (following) renderHud();
}

function restorePlayer() {
  if (!state.player) { playerMarker?.remove(); playerMarker = null; updatePlayerUI(); return; }
  const ll = toLngLat(state.player.x, state.player.y);
  if (!playerMarker) {
    const el = document.createElement('div');
    el.className = 'player-marker';
    el.title = 'Você está aqui (arraste para ajustar)';
    playerMarker = new maplibregl.Marker({ element: el, draggable: true }).setLngLat(ll).addTo(map);
    playerMarker.on('dragend', () => {
      const { lng, lat } = playerMarker.getLngLat();
      const [x, y] = fromLngLat(lng, lat);
      update({ player: { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 } });
      updatePlayerUI();
      if (following) renderHud();
    });
  } else playerMarker.setLngLat(ll);
  updatePlayerUI();
}

function nearestDistrict(x, y) {
  let best = '', bd = Infinity;
  for (const d of db.districts) {
    if (d.imp === 'major') continue;
    const dd = (d.x - x) ** 2 + (d.y - y) ** 2;
    if (dd < bd) { bd = dd; best = d.name; }
  }
  return best;
}

function updatePlayerUI() {
  const p = state.player;
  $('#player-short').textContent = p ? `perto de ${nearestDistrict(p.x, p.y)}` : 'não marcada';
  $('[data-act="pick-player"]').textContent = p ? '📍 Mudar minha posição' : '📍 Marcar minha posição no mapa';
}

function startPicking() {
  picking = true;
  document.body.classList.add('picking');
  $('#pick-hint').hidden = false;
  $('#tool-player').classList.add('active');
  if (isMobile()) document.body.classList.remove('panel-open');
}
function stopPicking() {
  picking = false;
  document.body.classList.remove('picking');
  $('#pick-hint').hidden = true;
  $('#tool-player').classList.remove('active');
}

// ---------------------------------------------------------------------------
// menu de contexto
// ---------------------------------------------------------------------------
function showCtx(point, lngLat, it) {
  const menu = $('#ctxmenu');
  const [x, y] = fromLngLat(lngLat.lng, lngLat.lat);
  const opts = [];
  if (it) {
    opts.push({ title: displayName(it) });
    opts.push({ label: isCollected(it) ? `↺ Desmarcar ${kindOf(it).on}` : `✓ ${kindOf(it).off}`, fn: () => toggleCollected(it) });
    opts.push({ label: picks.has(keyOf(it)) ? '★ Tirar da minha lista' : '☆ Pôr na minha lista', fn: () => togglePick(it) });
    opts.push({ label: '📍 Estou neste item', fn: () => setPlayer({ x: it.x, y: it.y }) });
  }
  opts.push({ label: '📍 Estou aqui', fn: () => setPlayer({ x, y }) });
  opts.push({ label: '🧭 Calcular rota a partir daqui', fn: () => { setPlayer({ x, y }); setOpt('start', 'player'); showTab('rota'); openPanel(); calculateRoute(); } });
  opts.push({ label: '⧉ Copiar coordenadas', fn: () => navigator.clipboard?.writeText(`${Math.round(x)}, ${Math.round(y)}`).then(() => toast('Coordenadas copiadas.')) });
  menu.innerHTML = '';
  for (const o of opts) {
    if (o.title) { const t = document.createElement('div'); t.className = 'ctx-title'; t.textContent = o.title; menu.append(t); continue; }
    const b = document.createElement('button');
    b.type = 'button'; b.role = 'menuitem'; b.textContent = o.label;
    b.onclick = () => { hideCtx(); o.fn(); };
    menu.append(b);
  }
  const r = map.getContainer().getBoundingClientRect();
  menu.hidden = false;
  const w = menu.offsetWidth, h = menu.offsetHeight;
  menu.style.left = `${Math.min(r.left + point.x, innerWidth - w - 8)}px`;
  menu.style.top = `${Math.min(r.top + point.y, innerHeight - h - 8)}px`;
  menu.querySelector('button')?.focus({ preventScroll: true });
}
function hideCtx() { $('#ctxmenu').hidden = true; }

// ---------------------------------------------------------------------------
// painel: categorias e contadores
// ---------------------------------------------------------------------------
const EYE = '<svg viewBox="0 0 24 24"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>';
const EYE_OFF = '<svg viewBox="0 0 24 24"><path d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.2 6.2A17 17 0 0 0 2 12s3.6 7 10 7a9.7 9.7 0 0 0 5.8-1.8"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>';
const CARET = '<svg class="caret" viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg>';

function counts() {
  const byCat = new Map();
  for (const c of db.categories) byCat.set(c.id, { done: 0, total: c.total });
  for (const [k, list] of db.itemsByKey) {
    if (state.collected[k]) byCat.get(list[0].c).done++;
  }
  // grupos com colecionáveis contam só esses; os outros (lojas, veículos…) contam tudo
  const byGroup = new Map();
  let done = 0, total = 0;
  for (const g of db.groups) {
    const counted = g.cats.filter((c) => c.count);
    const list = counted.length ? counted : g.cats;
    let d = 0, t = 0;
    for (const c of list) { d += byCat.get(c.id).done; t += byCat.get(c.id).total; }
    byGroup.set(g.id, { done: d, total: t, counted: counted.length > 0 });
    if (counted.length) { done += d; total += t; }
  }
  return { byCat, byGroup, all: { done, total } };
}

function renderCategories() {
  const vis = visibleSet();
  const open = new Set(state.openGroups || ['collectible_cards']);
  const collapsed = new Set(db.groups.map((g) => g.id).filter((id) => !open.has(id)));
  const box = $('#cat-list');
  box.innerHTML = db.groups.map((g) => {
    const allOn = g.cats.every((c) => vis.has(c.id));
    const anyOn = g.cats.some((c) => vis.has(c.id));
    return `<div class="group${collapsed.has(g.id) ? ' collapsed' : ''}" data-group="${g.id}">
      <div class="group-head">
        <button type="button" class="group-toggle" aria-expanded="${!collapsed.has(g.id)}">${CARET}<span class="group-name">${esc(g.name)}</span></button>
        <span class="count" data-gcount="${g.id}"></span>
        <button type="button" class="eye" data-geye="${g.id}" aria-pressed="${anyOn}" title="${allOn ? 'Esconder grupo' : 'Mostrar grupo'}">${anyOn ? EYE : EYE_OFF}</button>
      </div>
      <div class="group-body">
        ${g.cats.map((c) => `
          <div class="cat${vis.has(c.id) ? '' : ' off'}" data-cat="${c.id}">
            <button type="button" class="cat-main" aria-pressed="${vis.has(c.id)}" title="Mostrar/esconder">
              <img src="${iconURL(c.id)}" alt=""><span class="cat-name">${esc(c.name)}</span><span class="count" data-ccount="${c.id}"></span>
            </button>
            <button type="button" class="solo" title="Mostrar só esta categoria" aria-label="Mostrar só ${esc(c.name)}">◎</button>
            <div class="cat-bar"><i data-cbar="${c.id}"></i></div>
          </div>`).join('')}
      </div>
    </div>`;
  }).join('');
  renderCounts();
}

function renderCounts() {
  const { byCat, byGroup, all } = counts();
  for (const el of $$('[data-ccount]')) {
    const v = byCat.get(el.dataset.ccount);
    el.textContent = `${v.done}/${v.total}`;
    el.classList.toggle('full', v.done === v.total && v.total > 0);
  }
  for (const el of $$('[data-cbar]')) {
    const v = byCat.get(el.dataset.cbar);
    el.style.width = `${(100 * v.done) / (v.total || 1)}%`;
  }
  for (const el of $$('[data-gcount]')) {
    const v = byGroup.get(el.dataset.gcount);
    el.textContent = `${nf(v.done)}/${nf(v.total)}`;
    el.classList.toggle('full', v.done === v.total && v.total > 0);
  }
  const cards = byGroup.get('collectible_cards');
  $('#cards-done').textContent = nf(cards.done);
  $('#cards-total').textContent = nf(cards.total);
  $('#cards-bar').style.width = `${(100 * cards.done) / (cards.total || 1)}%`;
  $('#all-count').textContent = `${nf(all.done)} de ${nf(all.total)} colecionáveis no total`;
  $('#fab-count').textContent = `${cards.done}/${cards.total}`;
  // aba progresso
  $('#group-progress').innerHTML = db.groups.filter((g) => byGroup.get(g.id).counted).map((g) => {
    const v = byGroup.get(g.id);
    const pct = Math.round((100 * v.done) / (v.total || 1));
    return `<div class="gp-row"><div class="gp-head"><span class="gp-name">${esc(g.name)}</span><span class="count${v.done === v.total ? ' full' : ''}">${nf(v.done)}/${nf(v.total)} · ${pct}%</span></div><div class="meter"><i style="width:${pct}%"></i></div></div>`;
  }).join('');
  renderCem(byCat);
}

// ---------------------------------------------------------------------------
// lista do 100% (A Long Road)
// ---------------------------------------------------------------------------
const cemOpen = new Set();
function cemCats(m) {
  const a = m.auto;
  if (!a) return [];
  if (a.special === 'cardsets') return groupCats('collectible_cards');
  return [...(a.cats || []), ...(a.grupo ? groupCats(a.grupo) : [])];
}
function cemValue(m, byCat) {
  const a = m.auto;
  if (!a) return Math.max(0, +(state.counters?.[m.id]) || 0);
  if (a.special === 'cardsets') return groupCats('collectible_cards').filter((c) => { const v = byCat.get(c); return v && v.total && v.done >= v.total; }).length;
  return cemCats(m).reduce((n, c) => n + (byCat.get(c)?.done || 0), 0);
}
function renderCem(byCat = counts().byCat) {
  const box = $('#cem-list');
  if (!box) return;
  let met = 0, all = 0, sum = 0;
  const html = CEM.map((sec) => {
    let secMet = 0;
    const rows = sec.metas.map((m) => {
      const v = cemValue(m, byCat);
      const ok = v >= m.meta;
      all++; if (ok) { met++; secMet++; }
      sum += Math.min(1, v / m.meta);
      const of = m.total ? ` <small>de ${nf(m.total)}</small>` : '';
      const ctrl = m.auto
        ? `<span class="cem-auto"><b>${nf(v)}</b>/${nf(m.meta)}${m.un ? ' ' + m.un : ''}</span><button type="button" class="btn icon ghost cem-map" title="Ver no mapa" aria-label="Ver ${esc(m.nome)} no mapa">🗺</button>`
        : `<span class="cem-ctl"><button type="button" class="cem-step" data-d="-1" aria-label="Menos">−</button><input type="number" inputmode="numeric" min="0" value="${v}" aria-label="${esc(m.nome)}"><button type="button" class="cem-step" data-d="1" aria-label="Mais">+</button></span><span class="cem-meta">/${nf(m.meta)}${m.un ? ' ' + m.un : ''}</span>`;
      return `<div class="cem-row${ok ? ' ok' : ''}${m.auto ? ' is-auto' : ''}" data-m="${m.id}"><span class="cem-name">${ok ? '✓ ' : ''}${esc(m.nome)}${of}</span>${ctrl}</div>`;
    }).join('');
    return `<details class="cem-sec" data-sec="${sec.id}"${cemOpen.has(sec.id) ? ' open' : ''}><summary><span>${esc(sec.nome)}</span><span class="count${secMet === sec.metas.length ? ' full' : ''}">${secMet}/${sec.metas.length}</span></summary>${sec.nota ? `<p class="muted small">${esc(sec.nota)}</p>` : ''}${rows}</details>`;
  }).join('');
  // não redesenha enquanto a pessoa digita num contador
  if (!box.contains(document.activeElement) || document.activeElement.tagName !== 'INPUT') box.innerHTML = html;
  const pct = Math.round((100 * sum) / (all || 1));
  $('#cem-count').textContent = `${met}/${all} metas · ${pct}%`;
  $('#cem-count').classList.toggle('full', met === all);
  $('#cem-bar').style.width = `${pct}%`;
}
const cemById = new Map(CEM.flatMap((s) => s.metas.map((m) => [m.id, m])));
function setCounter(id, v) {
  const m = cemById.get(id);
  v = Math.max(0, Math.round(+v || 0));
  const before = +(state.counters?.[id]) || 0;
  update({ counters: { ...state.counters, [id]: v } });
  renderCem();
  if (m && before < m.meta && v >= m.meta) toast(`✓ <b>${esc(m.nome)}</b>: meta do 100% batida!`);
}
function setupCem() {
  const box = $('#cem-list');
  box.addEventListener('toggle', (ev) => {
    const d = ev.target.closest?.('.cem-sec');
    if (d) d.open ? cemOpen.add(d.dataset.sec) : cemOpen.delete(d.dataset.sec);
  }, true);
  box.addEventListener('click', (ev) => {
    const row = ev.target.closest('.cem-row');
    if (!row) return;
    const m = cemById.get(row.dataset.m);
    if (ev.target.closest('.cem-step')) {
      const d = +ev.target.closest('.cem-step').dataset.d * (m.passo || 1);
      setCounter(m.id, (+(state.counters?.[m.id]) || 0) + d);
    } else if (ev.target.closest('.cem-map')) {
      showTrophyOnMap({ nome: m.nome, cats: cemCats(m) });
    }
  });
  box.addEventListener('change', (ev) => {
    const row = ev.target.closest('.cem-row');
    if (row && ev.target.matches('input')) { ev.target.blur(); setCounter(row.dataset.m, ev.target.value); }
  });
  box.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && ev.target.matches('input')) ev.target.blur(); });
}

// ---------------------------------------------------------------------------
// busca
// ---------------------------------------------------------------------------
let searchSel = -1;
function renderSearchResults() {
  const q = $('#search').value.trim();
  const box = $('#search-results');
  if (!q) { box.hidden = true; return; }
  const res = search(q, 60);
  searchSel = res.length ? 0 : -1;
  box.innerHTML = res.length
    ? res.map((it, i) => {
      const cat = db.catById.get(it.c);
      return `<button type="button" class="result${isCollected(it) ? ' done' : ''}" role="option" data-id="${esc(it.id)}" aria-selected="${i === 0}">
        <img src="${iconURL(it.c)}" alt=""><span class="r-text"><span class="r-name">${esc(displayName(it))}</span><span class="r-sub">${esc(cat.name)}${it.near ? ' · ' + esc(it.near) : ''}${it.code ? ' · código ' + esc(it.code) : ''}</span></span></button>`;
    }).join('')
    : '<div class="result-empty">Nada encontrado.</div>';
  box.hidden = false;
}

// ---------------------------------------------------------------------------
// rota
// ---------------------------------------------------------------------------
function routeCandidates() {
  if (listMode()) return db.items.filter((it) => picks.has(keyOf(it)) && !isCollected(it));
  const vis = visibleSet();
  return db.items.filter((it) => vis.has(it.c) && !isCollected(it) && !platSkip.has(keyOf(it)));
}

// compara a rota salva com o que os filtros mostram agora (itens pendentes)
function routeDiff(candidateKeys) {
  const r = state.route;
  if (!r) return null;
  const inRoute = new Set();
  for (const id of r.ids) { const it = db.itemById.get(id); if (it && !isCollected(it)) inRoute.add(keyOf(it)); }
  let added = 0, removed = 0;
  for (const k of candidateKeys) if (!inRoute.has(k)) added++;
  for (const k of inRoute) if (!candidateKeys.has(k)) removed++;
  return { added, removed };
}

let routeStale = false;
function updateRouteTarget() {
  const items = routeCandidates();
  const keys = new Set(items.map(keyOf));
  const cats = new Set(items.map((i) => i.c));
  const list = listMode();
  $('#route-count').textContent = list && !keys.size
    ? 'Lista vazia'
    : `${nItens(keys.size)} em ${cats.size} ${cats.size === 1 ? 'categoria' : 'categorias'}`;
  $('#route-target-link').hidden = list;
  $('#route-calc').disabled = keys.size === 0;
  // tempo estimado de cada qualidade, para o tamanho desta rota
  for (const b of $$('#opt-quality button')) {
    const s = estimateSeconds(b.dataset.v, Math.max(1, keys.size), state.routeOpts.mode);
    b.querySelector('small').textContent = s < 60 ? `~${Math.max(1, Math.round(s))} s` : `~${Math.round(s / 60)} min`;
  }
  $('#route-lead').innerHTML = list
    ? 'A rota passa só pelos itens da <b>sua lista</b> que você <b>ainda não coletou</b>, de qualquer categoria, na ordem mais rápida.'
    : 'A rota passa por todos os itens <b>visíveis no mapa</b> que você <b>ainda não coletou</b>, na ordem mais rápida. Dá para <b>misturar</b>: ligue, por exemplo, cartas e escaneamentos WAiNK nos filtros.';

  const d = routeDiff(keys);
  routeStale = !!d && (d.added > 0 || d.removed > 0);
  $('#route-stale').hidden = !routeStale;
  $('#tabbtn-rota').classList.toggle('has-dot', routeStale);
  if (routeStale) {
    const parts = [];
    if (list) {
      if (d.added) parts.push(`<b>${nItens(d.added)}</b> da sua lista ${d.added === 1 ? 'não está' : 'não estão'} na rota`);
      if (d.removed) parts.push(`<b>${nItens(d.removed)}</b> da rota ${d.removed === 1 ? 'não está' : 'não estão'} na sua lista`);
    } else {
      if (d.added) parts.push(`<b>${nItens(d.added)}</b> ${d.added === 1 ? 'visível não está' : 'visíveis não estão'} na rota`);
      if (d.removed) parts.push(`<b>${nItens(d.removed)}</b> da rota ${d.removed === 1 ? 'está escondido' : 'estão escondidos'} pelos filtros`);
    }
    $('#route-stale-text').innerHTML = `A rota está diferente da seleção atual: ${parts.join(' e ')}. Ela não muda sozinha.`;
    $('#tabbtn-rota').title = 'A rota está diferente dos filtros atuais';
  } else {
    $('#tabbtn-rota').removeAttribute('title');
  }
}

// recalcula com os filtros atuais, saindo da posição do jogador se ela estiver marcada
function recalcRoute() {
  if (state.player) setOpt('start', 'player');
  calculateRoute();
}

// ---------------------------------------------------------------------------
// minha lista: itens escolhidos à mão para a rota (qualquer categoria)
// ---------------------------------------------------------------------------
function setSource(v) {
  setOpt('source', v);
  applyFilters();
  updateRouteTarget();
  renderPickPanel();
}

function setPicks(keys, value) {
  let changed = 0;
  for (const k of keys) {
    if (value && !picks.has(k)) { picks.add(k); changed++; }
    if (!value && picks.has(k)) { picks.delete(k); changed++; }
  }
  if (!changed) return 0;
  const wasStale = routeStale;
  update({ picks: [...picks] });
  refreshItemSource();
  applyFilters();
  updateRouteTarget();
  renderPickPanel();
  updateChooseHint();
  if (popup?.isOpen() && selectedId) popup.setDOMContent(popupContent(db.itemById.get(selectedId)));
  if (listMode()) maybeToastStale(wasStale);
  return changed;
}

function togglePick(it) {
  const k = keyOf(it);
  const value = !picks.has(k);
  setPicks([k], value);
  if (choosing) return; // no modo escolher, o contador do aviso já mostra
  if (value && !listMode()) {
    toast(`☆ <b>${esc(displayName(it))}</b> está na sua lista (${nItens(picks.size)}).`, {
      action: { label: 'Usar a lista na rota', fn: () => { setSource('list'); showTab('rota'); openPanel(); } }, timeout: 5000,
    });
  } else {
    toast(value ? `☆ <b>${esc(displayName(it))}</b> está na sua lista (${nItens(picks.size)}).` : `${esc(displayName(it))} saiu da sua lista.`);
  }
}

function addVisibleToPicks() {
  const vis = visibleSet();
  const keys = [...new Set(db.items.filter((it) => vis.has(it.c) && !isCollected(it)).map(keyOf))].filter((k) => !picks.has(k));
  if (!keys.length) { toast('Todos os itens visíveis já estão na sua lista.'); return; }
  setPicks(keys, true);
  toast(`${nItens(keys.length)} ${keys.length === 1 ? 'entrou' : 'entraram'} na sua lista.`, { action: { label: 'Desfazer', fn: () => setPicks(keys, false) } });
}

async function clearPicks() {
  if (!picks.size) return;
  const ok = await confirmDialog('Limpar sua lista?', `Os ${nItens(picks.size)} da sua lista serão tirados dela. Seu progresso de coletados continua igual.`, [
    { label: 'Cancelar', value: false, cls: 'ghost' }, { label: 'Limpar lista', value: true, cls: 'primary' },
  ]);
  if (!ok) return;
  const keys = [...picks];
  setPicks(keys, false);
  toast('Lista limpa.', { action: { label: 'Desfazer', fn: () => setPicks(keys, true) } });
}

function renderPickPanel() {
  const list = listMode();
  $('#pick-panel').hidden = !list;
  $('#picks-short').textContent = picks.size ? `${nItens(picks.size)} ${picks.size === 1 ? 'escolhido' : 'escolhidos'}` : 'escolha no mapa';
  $('#choose-toggle').textContent = choosing ? '✓ Concluir escolha' : '☆ Escolher no mapa';
  $('#choose-toggle').setAttribute('aria-pressed', String(choosing));
  $('#picks-clear').disabled = !picks.size;
  if (!list) return;
  const box = $('#pick-list');
  if (!picks.size) {
    box.innerHTML = '<li class="pick-empty">Sua lista está vazia. Toque em <b>☆ Escolher no mapa</b> e depois nos ícones que quiser, de qualquer categoria. Também dá para usar o botão ☆ do popup de cada item ou o clique direito.</li>';
    return;
  }
  const catOrder = new Map(db.categories.map((c, i) => [c.id, i]));
  const rows = [...picks].map((k) => (db.itemsByKey.get(k) || [db.itemById.get(k)]).filter(Boolean)[0]).filter(Boolean);
  rows.sort((a, b) => (catOrder.get(a.c) - catOrder.get(b.c)) || displayName(a).localeCompare(displayName(b), 'pt-BR'));
  box.innerHTML = rows.map((it) => {
    const cat = db.catById.get(it.c);
    return `<li class="pick-row${isCollected(it) ? ' done' : ''}" data-id="${esc(it.id)}">
      <img src="${iconURL(it.c)}" alt="">
      <span class="s-text"><span class="s-name">${esc(displayName(it))}</span><span class="s-sub">${esc(cat.name)}${it.near ? ' · ' + esc(it.near) : ''}${isCollected(it) ? ' · coletado' : ''}</span></span>
      <button type="button" class="pick-remove" data-k="${esc(keyOf(it))}" aria-label="Tirar da lista" title="Tirar da lista">✕</button>
    </li>`;
  }).join('');
}

function updateChooseHint() {
  $('#choose-count').textContent = nItens(picks.size);
}

function startChoosing() {
  if (picking) stopPicking();
  if (following) stopFollow();
  if (!listMode()) setSource('list');
  choosing = true;
  document.body.classList.add('choosing');
  $('#choose-hint').hidden = false;
  if (popup?.isOpen()) popup.remove();
  applyFilters();
  updateChooseHint();
  renderPickPanel();
  if (isMobile()) document.body.classList.remove('panel-open');
}

function stopChoosing() {
  if (!choosing) return;
  choosing = false;
  document.body.classList.remove('choosing');
  $('#choose-hint').hidden = true;
  applyFilters();
  renderPickPanel();
  if (isMobile()) { showTab('rota'); openPanel(); }
}


function setSeg(sel, value) {
  for (const b of $$(`${sel} button`)) b.setAttribute('aria-checked', String(b.dataset.v === value));
}
function setOpt(name, value) {
  update({ routeOpts: { ...state.routeOpts, [name]: value } });
  setSeg(`#opt-${name}`, value);
}

const PHASES = { graph: 'Carregando as estradas…', matrix: 'Medindo o caminho entre os itens', solve: 'Otimizando a ordem', legs: 'Traçando o caminho' };

async function calculateRoute() {
  const items = routeCandidates();
  if (!items.length) { toast('Nenhum item pendente nas categorias visíveis.'); return; }
  const keys = new Set(items.map(keyOf));
  if (keys.size > MAX_ROUTE) {
    toast(`São ${nf(keys.size)} itens. Para não travar, escolha no máximo ${nf(MAX_ROUTE)} (use os filtros).`, { timeout: 6000 });
    return;
  }
  const opts = state.routeOpts;
  if (keys.size > 1500) toast(`Rota grande (${nItens(keys.size)}): o cálculo leva ~${Math.ceil(estimateSeconds(opts.quality, keys.size, opts.mode))} s. Pode continuar usando o mapa.`, { timeout: 6000 });
  let start = null;
  if (opts.start === 'player') {
    if (state.player) start = state.player;
    else toast('Você não marcou sua posição, então o app escolheu o melhor ponto de partida.', { timeout: 5000 });
  }
  const job = ++routeJob;
  const prog = $('#route-progress');
  prog.hidden = false;
  $('#route-calc').disabled = true;
  const bar = $('#route-progress .meter i');
  const text = $('#route-progress-text');
  bar.style.width = '0%';
  text.textContent = 'Preparando…';
  const weights = opts.mode === 'air' ? { solve: [0, 0.95], legs: [0.95, 1] } : { graph: [0, 0.05], matrix: [0.05, 0.4], solve: [0.4, 0.92], legs: [0.92, 1] };
  try {
    const route = await planRoute(items, { ...opts, start }, (p) => {
      if (job !== routeJob) return;
      const w = weights[p.phase] || [0, 1];
      bar.style.width = `${(100 * (w[0] + (w[1] - w[0]) * (p.progress || 0))).toFixed(1)}%`;
      let t = PHASES[p.phase] || 'Calculando…';
      if (p.phase === 'matrix' || p.phase === 'legs') t += ` · ${Math.round((p.progress || 0) * 100)}%`;
      if (p.phase === 'solve' && Number.isFinite(p.cost)) t += ` · ${formatDuration(p.cost)} de deslocamento`;
      text.textContent = t;
    });
    if (job !== routeJob) return;
    const wasFollowing = following;
    stopFollow();
    routeLegs = route.legs;
    const saved = {
      ids: route.ids, mode: route.mode, roundTrip: route.roundTrip, start: route.start, createdAt: route.createdAt,
      legs: route.legs.map((l) => ({ m: Math.round(l.metres), s: Math.round(l.seconds), d: l.direct ? 1 : 0 })),
      index: 0, skipped: [], following: false,
    };
    update({ route: saved });
    renderRoute();
    if (wasFollowing) startFollow();
    else fitRoute();
    toast(`Rota pronta: ${nf(saved.ids.length)} ${saved.ids.length === 1 ? 'parada' : 'paradas'}.`);
  } catch (err) {
    if (err.message !== 'cancelado') { console.error(err); toast('Não foi possível calcular a rota: ' + esc(err.message), { timeout: 6000 }); }
  } finally {
    if (job === routeJob) { prog.hidden = true; updateRouteTarget(); }
  }
}

function legInto(i) {
  // trecho que chega na parada i (0 = primeira parada)
  const r = state.route;
  return r.start ? i : i - 1;
}

function stopState(i) {
  const it = db.itemById.get(state.route.ids[i]);
  if (!it) return 'd';
  if (isCollected(it)) return 'd';
  if (following && i === state.route.index) return 'c';
  return 'p';
}

function renderRouteOnMap() {
  const r = state.route;
  if (!r) {
    map.getSource('route').setData(emptyFC());
    map.getSource('route-stops').setData(emptyFC());
    return;
  }
  const stops = [];
  r.ids.forEach((id, i) => {
    const it = db.itemById.get(id);
    if (!it) return;
    const st = stopState(i);
    stops.push({ type: 'Feature', properties: { n: i + 1, st, sk: st === 'c' ? -1 : i }, geometry: { type: 'Point', coordinates: toLngLat(it.x, it.y) } });
  });
  map.getSource('route-stops').setData({ type: 'FeatureCollection', features: stops });
  if (!routeLegs) { map.getSource('route').setData(emptyFC()); return; }
  const n = routeLegs.length;
  const legFeatures = routeLegs.map((leg, li) => {
    const stop = r.start ? li : li + 1; // parada onde o trecho chega
    let st = 'p';
    if (stop < r.ids.length) st = stopState(stop);
    const coords = [];
    for (let k = 0; k < leg.coords.length; k += 2) coords.push(toLngLat(leg.coords[k], leg.coords[k + 1]));
    return { type: 'Feature', properties: { i: li, t: n > 1 ? li / (n - 1) : 0, st, direct: leg.direct ? 1 : 0 }, geometry: { type: 'LineString', coordinates: coords } };
  });
  map.getSource('route').setData({ type: 'FeatureCollection', features: legFeatures });
}

function routeTotals(fromIndex = 0) {
  const r = state.route;
  let metres = 0, seconds = 0, stops = 0;
  r.ids.forEach((id, i) => {
    if (i < fromIndex) return;
    const it = db.itemById.get(id);
    if (!it || isCollected(it)) return;
    stops++;
    const li = legInto(i);
    const leg = li >= 0 ? r.legs[li] : null;
    if (leg) { metres += leg.m; seconds += leg.s; }
  });
  seconds += stops * (STOP_OVERHEAD[r.mode] || 20);
  return { metres, seconds, stops };
}

function renderRouteStats() {
  const r = state.route;
  if (!r) return;
  let metres = 0, seconds = 0;
  for (const l of r.legs) { metres += l.m; seconds += l.s; }
  seconds += r.ids.length * (STOP_OVERHEAD[r.mode] || 20);
  const pending = routeTotals(0);
  $('#stat-stops').textContent = nf(r.ids.length);
  $('#stat-dist').textContent = formatDistance(metres);
  $('#stat-time').textContent = formatDuration(seconds);
  const done = r.ids.length - pending.stops;
  const when = new Date(r.createdAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
  $('#route-meta').textContent = `${r.mode === 'air' ? 'Helicóptero, linha reta' : 'Carro, pelas estradas'} · ${r.start ? 'saindo da sua posição' : 'melhor ponto de partida'}${r.roundTrip ? ' · ida e volta' : ''} · ${done} de ${r.ids.length} feitas · calculada em ${when}. O tempo inclui ~${STOP_OVERHEAD[r.mode]} s por parada.`;
  $('#route-follow').textContent = following ? '■ Parar de seguir' : done > 0 ? '▶ Continuar rota' : '▶ Seguir rota';
}

function renderRouteList() {
  const r = state.route;
  const list = $('#route-list');
  if (!r) { list.innerHTML = ''; return; }
  const skipped = new Set(r.skipped || []);
  list.innerHTML = r.ids.map((id, i) => {
    const it = db.itemById.get(id);
    if (!it) return '';
    const cat = db.catById.get(it.c);
    const st = stopState(i);
    const li = legInto(i);
    const leg = li >= 0 ? r.legs[li] : null;
    const cls = ['stop', st === 'd' ? 'done' : '', st === 'c' ? 'current' : '', skipped.has(id) && st !== 'd' ? 'skipped' : ''].join(' ');
    return `<li class="${cls}" data-i="${i}">
      <span class="num">${i + 1}</span>
      <span class="s-text"><span class="s-name">${esc(displayName(it))}</span><span class="s-sub">${esc(cat.name)}${it.near ? ' · ' + esc(it.near) : ''}${leg ? ' · +' + formatDistance(leg.m) : ''}</span></span>
      <button type="button" class="s-check" aria-label="${st === 'd' ? 'Desmarcar' : 'Marcar como coletado'}" title="${st === 'd' ? 'Desmarcar' : 'Marcar como coletado'}">✓</button>
    </li>`;
  }).join('');
}

function renderRoute() {
  const has = !!state.route;
  $('#route-result').hidden = !has;
  renderRouteOnMap();
  if (has) { renderRouteStats(); renderRouteList(); }
}

function fitRoute() {
  const r = state.route;
  if (!r) return;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const add = (x, y) => { minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); };
  if (r.start) add(r.start.x, r.start.y);
  for (const id of r.ids) { const it = db.itemById.get(id); if (it) add(it.x, it.y); }
  if (!Number.isFinite(minX)) return;
  if (isMobile()) document.body.classList.remove('panel-open');
  map.fitBounds([toLngLat(minX, minY), toLngLat(maxX, maxY)], { padding: 50, maxZoom: 15, duration: 800 });
}

async function restoreRoute() {
  const r = state.route;
  if (!r) { renderRoute(); return; }
  r.ids = r.ids.filter((id) => db.itemById.has(id));
  routeLegs = null;
  renderRoute();
  if (r.following) startFollow(false);
  try {
    const legs = await computeLegs(r);
    if (state.route !== r) return;
    routeLegs = legs;
    renderRouteOnMap();
  } catch (e) { console.warn('Não foi possível redesenhar a rota', e); }
}

function clearRoute() {
  stopFollow();
  routeLegs = null;
  update({ route: null });
  renderRoute();
  updateRouteTarget();
}

function exportRouteCSV() {
  const r = state.route;
  if (!r) return;
  const head = ['ordem', 'id', 'nome', 'variante', 'categoria', 'perto_de', 'x', 'y', 'z', 'codigo', 'coletado', 'trecho_m', 'trecho_s'];
  const rows = r.ids.map((id, i) => {
    const it = db.itemById.get(id);
    const li = legInto(i);
    const leg = li >= 0 ? r.legs[li] : null;
    return [i + 1, it.id, it.n, it.v || '', db.catById.get(it.c).name, it.near || '', Math.round(it.x), Math.round(it.y), Math.round(it.z), it.code || '', isCollected(it) ? 'sim' : 'nao', leg?.m ?? '', leg?.s ?? ''];
  });
  const csv = [head, ...rows].map((row) => row.map((v) => {
    const s = String(v);
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }).join(';')).join('\r\n');
  download(`rota-gta6-bragaty-${new Date().toISOString().slice(0, 10)}.csv`, '﻿' + csv, 'text/csv;charset=utf-8');
}

// ---------------------------------------------------------------------------
// seguir a rota (modo "próximo item")
// ---------------------------------------------------------------------------
function firstPending(from) {
  const r = state.route;
  for (let i = Math.max(0, from); i < r.ids.length; i++) {
    const it = db.itemById.get(r.ids[i]);
    if (it && !isCollected(it)) return i;
  }
  for (let i = 0; i < Math.min(from, r.ids.length); i++) {
    const it = db.itemById.get(r.ids[i]);
    if (it && !isCollected(it)) return i;
  }
  return -1;
}

function startFollow(focus = true) {
  const r = state.route;
  if (!r) return;
  const i = firstPending(r.index || 0);
  if (i < 0) { toast('Todas as paradas desta rota já foram coletadas. 🎉'); return; }
  following = true;
  r.index = i; r.following = true; save();
  document.body.classList.add('following');
  $('#hud').hidden = false;
  updatePadding();
  if (popup?.isOpen()) popup.remove();
  renderHud();
  renderRouteOnMap(); renderRouteList(); renderRouteStats();
  if (focus) focusCurrent();
  if (isMobile()) document.body.classList.remove('panel-open');
  keepAwake(true);
}

// tela ligada enquanto segue a rota (Wake Lock; o celular não apaga no meio do jogo)
let wakeLock = null;
async function keepAwake(on) {
  try {
    if (on && following && state.keepAwake !== false && 'wakeLock' in navigator && document.visibilityState === 'visible') {
      if (!wakeLock || wakeLock.released) wakeLock = await navigator.wakeLock.request('screen');
    } else if (!on && wakeLock) {
      await wakeLock.release(); wakeLock = null;
    }
  } catch { wakeLock = null; }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && following) keepAwake(true); });

function stopFollow() {
  if (!following) return;
  following = false;
  if (state.route) { state.route.following = false; save(); }
  document.body.classList.remove('following');
  $('#hud').hidden = true;
  keepAwake(false);
  updatePadding();
  select(null);
  if (state.route) { renderRouteOnMap(); renderRouteList(); renderRouteStats(); }
}

function currentStop() {
  const r = state.route;
  return r ? db.itemById.get(r.ids[r.index]) : null;
}

function renderHud() {
  const r = state.route;
  const it = currentStop();
  if (!r || !it) { stopFollow(); return; }
  const cat = db.catById.get(it.c);
  const done = isCollected(it);
  $('#hud-n').textContent = r.index + 1;
  $('#hud-total').textContent = r.ids.length;
  $('#hud-icon').src = iconURL(it.c);
  $('#hud-name').textContent = displayName(it);
  $('#hud-sub').textContent = `${cat.name}${it.near ? ' · perto de ' + it.near : ''}`;
  const li = legInto(r.index);
  const leg = li >= 0 ? r.legs[li] : null;
  let dist = leg ? `${formatDistance(leg.m)} · ~${formatDuration(leg.s)}` : 'primeira parada';
  if (state.player) {
    const d = Math.hypot(state.player.x - it.x, state.player.y - it.y);
    dist = `${formatDistance(d)} de você`;
  }
  $('#hud-dist').textContent = dist;
  const code = $('#hud-code');
  code.hidden = !it.code;
  if (it.code) code.innerHTML = `Código<b>${esc(it.code)}</b>`;
  const btn = $('#hud-done');
  btn.classList.toggle('is-done', done);
  btn.textContent = done ? '✓ Coletado' : '✓ Coletei';
  const rem = routeTotals(0);
  const total = r.ids.length;
  $('#hud-bar').style.width = `${(100 * (total - rem.stops)) / (total || 1)}%`;
  $('#hud-remaining').textContent = rem.stops ? `Faltam ${nf(rem.stops)} · ~${formatDuration(rem.seconds)}` : 'Rota concluída!';
  $('#hud-link').href = `${GTAVIMAP_URL}?marker=${encodeURIComponent(it.id)}`;
  select(it.id);
  updatePadding();
}

function focusCurrent() {
  const r = state.route;
  const it = currentStop();
  if (!it) return;
  let from = state.player;
  if (!from && r.index > 0) { const prev = db.itemById.get(r.ids[r.index - 1]); if (prev) from = prev; }
  if (from && Math.hypot(from.x - it.x, from.y - it.y) > 30) {
    const minX = Math.min(from.x, it.x), maxX = Math.max(from.x, it.x), minY = Math.min(from.y, it.y), maxY = Math.max(from.y, it.y);
    map.fitBounds([toLngLat(minX, minY), toLngLat(maxX, maxY)], { padding: 70, maxZoom: 16, duration: 700 });
  } else {
    map.easeTo({ center: toLngLat(it.x, it.y), zoom: Math.max(map.getZoom(), 15), duration: 700 });
  }
}

function hudDone() {
  const it = currentStop();
  if (!it) return;
  if (isCollected(it)) { setCollected(it, false); return; }
  setCollected(it, true, { undo: false });
  navigator.vibrate?.(25);
  if (state.followCollect) setPlayer({ x: it.x, y: it.y });
  advance();
  toast(`✓ <b>${esc(displayName(it))}</b> coletado`, {
    action: { label: 'Desfazer', fn: () => { setCollected(it, false, { undo: false }); state.route.index = state.route.ids.indexOf(it.id); save(); renderHud(); renderRouteOnMap(); renderRouteList(); focusCurrent(); } },
  });
}

function advance(skip = false) {
  const r = state.route;
  if (skip) {
    const id = r.ids[r.index];
    r.skipped = [...new Set([...(r.skipped || []), id])];
  }
  // próxima pendente depois da atual, sem voltar às puladas
  const skipped = new Set(r.skipped || []);
  let next = -1;
  for (let i = r.index + 1; i < r.ids.length; i++) {
    const it = db.itemById.get(r.ids[i]);
    if (it && !isCollected(it) && !skipped.has(it.id)) { next = i; break; }
  }
  if (next < 0) next = firstPending(0);
  if (next < 0) {
    save();
    stopFollow();
    renderRoute();
    toast('🎉 Rota concluída! Todos os itens desta rota foram coletados.', { timeout: 6000 });
    return;
  }
  r.index = next;
  save();
  renderHud();
  renderRouteOnMap();
  renderRouteList();
  renderRouteStats();
  focusCurrent();
  $('.stop.current')?.scrollIntoView({ block: 'nearest' });
}

function goPrev() {
  const r = state.route;
  if (!r || r.index <= 0) return;
  r.index--;
  // voltou de propósito para esta parada: ela deixa de contar como pulada
  if (r.skipped?.length) r.skipped = r.skipped.filter((id) => id !== r.ids[r.index]);
  save();
  renderHud(); renderRouteOnMap(); renderRouteList();
  focusCurrent();
}

// ---------------------------------------------------------------------------
// painel e interface
// ---------------------------------------------------------------------------
function showTab(name) {
  for (const b of $$('.tabs [role="tab"]')) b.setAttribute('aria-selected', String(b.dataset.tab === name));
  for (const p of $$('.tab-panel')) p.hidden = p.id !== `tab-${name}`;
  $('.panel-body').scrollTop = 0;
}
function openPanel() { document.body.classList.add('panel-open'); }

function setupUI() {
  // abas
  for (const b of $$('.tabs [role="tab"]')) b.addEventListener('click', () => showTab(b.dataset.tab));
  for (const b of $$('[data-tab-go]')) b.addEventListener('click', () => showTab(b.dataset.tabGo));

  // painel no celular
  $('#panel-open').addEventListener('click', openPanel);
  $('#panel-close').addEventListener('click', () => document.body.classList.remove('panel-open'));

  // filtros
  $('#cat-list').addEventListener('click', (ev) => {
    const vis = visibleSet();
    const gt = ev.target.closest('.group-toggle');
    if (gt) {
      const g = gt.closest('.group').dataset.group;
      const set = new Set(state.openGroups || ['collectible_cards']);
      set.has(g) ? set.delete(g) : set.add(g);
      update({ openGroups: [...set] });
      gt.closest('.group').classList.toggle('collapsed', !set.has(g));
      gt.setAttribute('aria-expanded', String(set.has(g)));
      return;
    }
    const ge = ev.target.closest('[data-geye]');
    if (ge) {
      const g = db.groupById.get(ge.dataset.geye);
      const anyOn = g.cats.some((c) => vis.has(c.id));
      for (const c of g.cats) anyOn ? vis.delete(c.id) : vis.add(c.id);
      setVisible(vis);
      return;
    }
    const cat = ev.target.closest('.cat')?.dataset.cat;
    if (!cat) return;
    if (ev.target.closest('.solo')) { setVisible(new Set([cat])); return; }
    if (ev.target.closest('.cat-main')) { vis.has(cat) ? vis.delete(cat) : vis.add(cat); setVisible(vis); }
  });
  $('#tab-mapa .quick').addEventListener('click', (ev) => {
    const a = ev.target.closest('[data-act]')?.dataset.act;
    if (a === 'show-all') setVisible(new Set(db.categories.map((c) => c.id)));
    if (a === 'hide-all') setVisible(new Set());
    if (a === 'only-cards') setVisible(new Set(groupCats('collectible_cards')));
    if (a === 'collectibles') setVisible(new Set(db.categories.filter((c) => c.count).map((c) => c.id)));
  });
  const hc = $('#hide-collected');
  hc.checked = state.hideCollected;
  hc.addEventListener('change', () => { update({ hideCollected: hc.checked }); applyFilters(); });

  // busca
  const si = $('#search');
  let st = 0;
  si.addEventListener('input', () => { clearTimeout(st); st = setTimeout(renderSearchResults, 80); });
  si.addEventListener('keydown', (ev) => {
    const items = $$('#search-results .result');
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      if (!items.length) return;
      searchSel = (searchSel + (ev.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      items.forEach((el, i) => el.setAttribute('aria-selected', String(i === searchSel)));
      items[searchSel].scrollIntoView({ block: 'nearest' });
    } else if (ev.key === 'Enter') {
      const el = items[searchSel] || items[0];
      if (el) { openItem(el.dataset.id, { fly: true }); $('#search-results').hidden = true; si.blur(); }
    } else if (ev.key === 'Escape') {
      si.value = ''; renderSearchResults(); si.blur();
    }
  });
  si.addEventListener('focus', () => { if (si.value) renderSearchResults(); });
  $('#search-results').addEventListener('click', (ev) => {
    const el = ev.target.closest('.result');
    if (!el) return;
    openItem(el.dataset.id, { fly: true });
    $('#search-results').hidden = true;
  });
  document.addEventListener('click', (ev) => {
    if (!ev.target.closest('.search')) $('#search-results').hidden = true;
    if (!ev.target.closest('#ctxmenu')) hideCtx();
  });

  // o que entra na rota: itens visíveis ou minha lista
  setSeg('#opt-source', state.routeOpts.source);
  $('#opt-source').addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-v]');
    if (!b) return;
    if (b.dataset.v !== 'list') stopChoosing();
    setSource(b.dataset.v);
  });
  $('#choose-toggle').addEventListener('click', () => (choosing ? stopChoosing() : startChoosing()));
  $('#choose-done').addEventListener('click', stopChoosing);
  $('#picks-add-visible').addEventListener('click', addVisibleToPicks);
  $('#picks-clear').addEventListener('click', clearPicks);
  $('#pick-list').addEventListener('click', (ev) => {
    const rm = ev.target.closest('.pick-remove');
    if (rm) { setPicks([rm.dataset.k], false); return; }
    const row = ev.target.closest('.pick-row');
    if (row) openItem(row.dataset.id, { fly: true });
  });

  // opções da rota
  setSeg('#opt-mode', state.routeOpts.mode);
  setSeg('#opt-start', state.routeOpts.start);
  setSeg('#opt-quality', state.routeOpts.quality);
  for (const name of ['mode', 'start', 'quality']) {
    $(`#opt-${name}`).addEventListener('click', (ev) => {
      const b = ev.target.closest('button[data-v]');
      if (!b) return;
      setOpt(name, b.dataset.v);
      if (name === 'mode') updateRouteTarget();
      if (name === 'start' && b.dataset.v === 'player' && !state.player) startPicking();
    });
  }
  const rt = $('#opt-roundtrip');
  rt.checked = state.routeOpts.roundTrip;
  rt.addEventListener('change', () => setOpt('roundTrip', rt.checked));
  $('[data-act="pick-player"]').addEventListener('click', startPicking);
  $('#tool-player').addEventListener('click', () => (picking ? stopPicking() : startPicking()));
  $('#pick-cancel').addEventListener('click', stopPicking);
  $('#route-calc').addEventListener('click', calculateRoute);
  $('#route-cancel').addEventListener('click', () => { routeJob++; cancelRoute(); $('#route-progress').hidden = true; updateRouteTarget(); });
  $('#route-follow').addEventListener('click', () => (following ? stopFollow() : startFollow()));
  $('#route-recalc').addEventListener('click', recalcRoute);
  $('#route-stale-recalc').addEventListener('click', recalcRoute);
  $('#route-fit').addEventListener('click', fitRoute);
  $('#route-csv').addEventListener('click', exportRouteCSV);
  $('#route-clear').addEventListener('click', async () => {
    const ok = await confirmDialog('Apagar a rota?', 'A rota calculada será apagada. Seu progresso de itens coletados continua salvo.', [
      { label: 'Cancelar', value: false, cls: 'ghost' }, { label: 'Apagar rota', value: true, cls: 'primary' },
    ]);
    if (ok) clearRoute();
  });
  $('#route-list').addEventListener('click', (ev) => {
    const li = ev.target.closest('.stop');
    if (!li) return;
    const i = Number(li.dataset.i);
    const it = db.itemById.get(state.route.ids[i]);
    if (ev.target.closest('.s-check')) { toggleCollected(it); return; }
    if (following) {
      state.route.index = i; save(); renderHud(); renderRouteOnMap(); renderRouteList(); focusCurrent();
    } else openItem(it.id, { fly: true });
  });

  // HUD
  $('#hud-done').addEventListener('click', hudDone);
  $('#hud-skip').addEventListener('click', () => advance(true));
  $('#hud-prev').addEventListener('click', goPrev);
  $('#hud-center').addEventListener('click', focusCurrent);
  $('#hud-close').addEventListener('click', stopFollow);

  // ferramentas
  $('#tool-theme').addEventListener('click', () => { update({ theme: state.theme === 'dark' ? 'light' : 'dark' }); applyTheme(); });
  $('#tool-basemap').addEventListener('click', () => {
    if (!hasTiles) { toast('Os tiles do mapa do jogo não estão nesta cópia do site (veja o README).'); return; }
    update({ basemap: state.basemap === 'game' ? 'vector' : 'game' }); applyTheme();
    toast(state.basemap === 'game' ? 'Fundo: mapa do jogo' : 'Fundo: mapa vetorial');
  });

  // preferências
  $('#opt-theme').addEventListener('click', (ev) => { const b = ev.target.closest('[data-v]'); if (b) { update({ theme: b.dataset.v }); applyTheme(); } });
  $('#opt-basemap').addEventListener('click', (ev) => { const b = ev.target.closest('[data-v]'); if (b) { update({ basemap: b.dataset.v }); applyTheme(); } });
  const lb = $('#opt-labels');
  lb.checked = state.labels;
  lb.addEventListener('change', () => { update({ labels: lb.checked }); applyTheme(false); });
  const fc = $('#opt-follow');
  fc.checked = state.followCollect;
  fc.addEventListener('change', () => update({ followCollect: fc.checked }));
  const ka = $('#opt-awake');
  ka.checked = state.keepAwake !== false;
  ka.addEventListener('change', () => { update({ keepAwake: ka.checked }); keepAwake(ka.checked); });
  const isz = $('#opt-iconscale');
  isz.value = state.iconScale;
  isz.addEventListener('input', () => { update({ iconScale: Number(isz.value) }); map.setLayoutProperty('items', 'icon-size', iconSizeExpr()); });

  // backup
  $('#export-file').addEventListener('click', () => {
    download(`progresso-gta6-bragaty-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(exportProgress(), null, 1));
    toast('Backup exportado.');
  });
  $('#import-file').addEventListener('click', () => $('#import-input').click());
  $('#import-input').addEventListener('change', async (ev) => {
    const file = ev.target.files[0];
    ev.target.value = '';
    if (!file) return;
    try { await importBackup(parseBackup(await file.text())); } catch (e) { toast('Arquivo inválido: ' + esc(e.message)); }
  });
  $('#qr-open').addEventListener('click', openQr);
  $('#qr-copy').addEventListener('click', async () => {
    if (!qrUrl) return;
    try { await navigator.clipboard.writeText(qrUrl); toast('Link copiado. Abra no celular (por exemplo, mande para você mesmo no WhatsApp).', { timeout: 5000 }); }
    catch { prompt('Copie o link:', qrUrl); }
  });
  $('#copy-code').addEventListener('click', async () => {
    const code = await encodeCode(Object.keys(state.collected));
    try { await navigator.clipboard.writeText(code); toast(`Código copiado (${nItens(Object.keys(state.collected).length)}). Cole no outro aparelho em “Colar código”.`, { timeout: 5000 }); }
    catch { prompt('Copie o código:', code); }
  });
  $('#paste-code').addEventListener('click', async () => {
    let text = '';
    try { text = await navigator.clipboard.readText(); } catch { /* sem permissão */ }
    if (!text || !text.startsWith('BTY')) text = prompt('Cole aqui o código de progresso:') || '';
    if (!text) return;
    try { await importBackup(parseBackup(await decodeCode(text.trim()))); } catch (e) { toast('Código inválido.'); }
  });
  $('#reset-progress').addEventListener('click', async () => {
    const ok = await confirmDialog('Zerar o progresso?', 'Todos os itens marcados como coletados e a rota atual serão apagados deste navegador. Dica: exporte um backup antes.', [
      { label: 'Cancelar', value: false, cls: 'ghost' }, { label: 'Zerar tudo', value: true, cls: 'primary' },
    ]);
    if (!ok) return;
    stopFollow();
    routeLegs = null;
    resetProgress();
    afterCollectedChange();
    renderRoute();
    renderTrophies();
    toast('Progresso zerado.');
  });

  // sobre
  $('#about-open').addEventListener('click', () => $('#about').showModal());

  // platina (botão nos filtros e na aba Troféus)
  document.addEventListener('click', (ev) => {
    if (ev.target.closest('[data-act="platinum"]')) showPlatinum();
  });

  // teclado
  document.addEventListener('keydown', (ev) => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) || document.activeElement?.isContentEditable;
    if (ev.key === 'Escape') {
      hideCtx();
      if (picking) stopPicking();
      else if (choosing) stopChoosing();
      else if ($('#lightbox').open) $('#lightbox').close();
      else if (popup?.isOpen()) popup.remove();
      return;
    }
    if (typing || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    if (ev.key === '/') { ev.preventDefault(); openPanel(); $('#search').focus(); return; }
    if (!following || $('dialog[open]')) return;
    if (ev.key === ' ' || (ev.key === 'Enter' && !ev.target.closest?.('button, a'))) { ev.preventDefault(); hudDone(); }
    else if (ev.key === 'ArrowRight') { ev.preventDefault(); advance(true); }
    else if (ev.key === 'ArrowLeft') { ev.preventDefault(); goPrev(); }
    else if (ev.key.toLowerCase() === 'c') focusCurrent();
  });
  addEventListener('resize', () => updatePadding());
}

async function importBackup(b) {
  const n = Object.keys(b.collected || {}).length;
  const choice = await confirmDialog('Importar progresso', `O backup tem ${nItens(n)} ${n === 1 ? 'coletado' : 'coletados'}. Juntar com o que você já tem aqui ou substituir tudo?`, [
    { label: 'Cancelar', value: null, cls: 'ghost' },
    { label: 'Substituir', value: 'replace', cls: '' },
    { label: 'Juntar', value: 'merge', cls: 'primary' },
  ]);
  if (!choice) return;
  stopFollow();
  applyBackup(b, choice);
  picks = new Set(state.picks || []);
  if (choice === 'replace') {
    setSeg('#opt-source', state.routeOpts.source);
    applyTheme(false);
    restorePlayer();
    $('#hide-collected').checked = state.hideCollected;
    applyFilters();
    renderCategories();
    routeLegs = null;
    restoreRoute();
  }
  applyFilters();
  afterCollectedChange();
  renderPickPanel();
  renderTrophies();
  toast(`Progresso importado (${nItens(n)}).`);
}

// código de progresso: "BTY1:" + base64url(deflate(JSON))
async function encodeCode(keys) {
  const json = JSON.stringify({ app: APP_ID, collected: keys });
  let bytes = new TextEncoder().encode(json);
  let tag = 'BTY0:';
  if (typeof CompressionStream !== 'undefined') {
    bytes = new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
    tag = 'BTY1:';
  }
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return tag + btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
async function decodeCode(code) {
  const m = /^BTY([01]):(.+)$/.exec(code.replace(/\s+/g, ''));
  if (!m) throw new Error('código inválido');
  const b64 = m[2].replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  let bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  if (m[1] === '1') bytes = new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
  return new TextDecoder().decode(bytes);
}

// ---------------------------------------------------------------------------
// passar o progresso para o celular por QR code (tudo vai no próprio link)
// ---------------------------------------------------------------------------
const b64url = (bytes) => { let bin = ''; for (const b of bytes) bin += String.fromCharCode(b); return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const unb64url = (str) => { const b = str.replace(/-/g, '+').replace(/_/g, '/'); return Uint8Array.from(atob(b + '='.repeat((4 - (b.length % 4)) % 4)), (c) => c.charCodeAt(0)); };
const pipeBytes = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
// só os pontos do arquivo principal: os veículos chegam depois e podem não estar carregados no outro aparelho
function baseKeys() {
  const keys = [];
  for (const [k, list] of db.itemsByKey) if (!db.catById.get(list[0].c)?.lazy) keys.push(k);
  return keys.sort();
}
function keysHash(keys) {
  let h = 0x811c9dc5;
  for (const k of keys) for (let i = 0; i <= k.length; i++) { h ^= i < k.length ? k.charCodeAt(i) : 10; h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36);
}
function toBits(n, has) {
  const u = new Uint8Array(Math.ceil(n / 8));
  for (let i = 0; i < n; i++) if (has(i)) u[i >> 3] |= 1 << (i & 7);
  return b64url(u);
}
function fromBits(str, n) {
  const u = unb64url(str || '');
  const out = [];
  for (let i = 0; i < n; i++) if (u[i >> 3] & (1 << (i & 7))) out.push(i);
  return out;
}
async function encodeTransfer() {
  const keys = baseKeys();
  const idx = new Map(keys.map((k, i) => [k, i]));
  const col = Object.keys(state.collected);
  const pk = [...(state.picks || [])];
  const T = db.trophies?.lista || [];
  const p = { a: 'g6', v: 1, n: keys.length, h: keysHash(keys), c: toBits(keys.length, (i) => !!state.collected[keys[i]]) };
  const xc = col.filter((k) => !idx.has(k));
  if (xc.length) p.x = xc;
  if (pk.length) { p.p = toBits(keys.length, (i) => picks.has(keys[i])); const xp = pk.filter((k) => !idx.has(k)); if (xp.length) p.px = xp; }
  const got = state.trophies || {};
  if (T.some((t) => got[t.id])) { p.tn = T.length; p.t = toBits(T.length, (i) => !!got[T[i].id]); }
  const k = Object.fromEntries(Object.entries(state.counters || {}).filter(([, v]) => v > 0));
  if (Object.keys(k).length) p.k = k;
  let bytes = new TextEncoder().encode(JSON.stringify(p));
  if (typeof CompressionStream === 'undefined') return '0' + b64url(bytes);
  return '1' + b64url(await pipeBytes(bytes, new CompressionStream('deflate-raw')));
}
async function decodeTransfer(code) {
  let bytes = unb64url(code.slice(1));
  if (code[0] === '1') bytes = await pipeBytes(bytes, new DecompressionStream('deflate-raw'));
  const p = JSON.parse(new TextDecoder().decode(bytes));
  if (p.a !== 'g6') throw new Error('não é um código deste mapa');
  const keys = baseKeys();
  if (p.n !== keys.length || p.h !== keysHash(keys)) throw new Error('o mapa foi atualizado: recarregue a página no computador e gere o QR de novo');
  const now = Date.now();
  const collected = {};
  for (const i of fromBits(p.c, keys.length)) collected[keys[i]] = now;
  for (const k of p.x || []) collected[k] = now;
  const b = { collected };
  if (p.p) b.picks = [...fromBits(p.p, keys.length).map((i) => keys[i]), ...(p.px || [])];
  const T = db.trophies?.lista || [];
  if (p.t && p.tn === T.length) b.trophies = Object.fromEntries(fromBits(p.t, T.length).map((i) => [T[i].id, now]));
  if (p.k) b.counters = p.k;
  return b;
}
let qrLib = null;
function loadQrLib() {
  qrLib ||= new Promise((ok, fail) => {
    const s = document.createElement('script');
    s.src = 'vendor/qrcode-generator/qrcode.js';
    s.onload = () => (window.qrcode ? ok(window.qrcode) : fail(new Error('QR')));
    s.onerror = () => { qrLib = null; fail(new Error('sem conexão')); };
    document.head.append(s);
  });
  return qrLib;
}
function qrSvg(qr) {
  const n = qr.getModuleCount(), m = 4, size = n + m * 2;
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + m} ${r + m}h1v1h-1z`;
  return `<svg viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" role="img" aria-label="QR code com o seu progresso"><rect width="${size}" height="${size}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}
let qrUrl = '';
async function openQr() {
  const dlg = $('#qr');
  $('#qr-box').innerHTML = '<div class="qr-wait">Gerando…</div>';
  dlg.showModal();
  try {
    const [lib, code] = await Promise.all([loadQrLib(), encodeTransfer()]);
    qrUrl = `${location.origin}${location.pathname}#p=${code}`;
    const qr = lib(0, 'L');
    qr.addData(qrUrl, 'Byte');
    qr.make();
    $('#qr-box').innerHTML = qrSvg(qr);
    const nC = Object.keys(state.collected).length, nT = Object.keys(state.trophies || {}).length, nK = Object.values(state.counters || {}).filter((v) => v > 0).length;
    $('#qr-what').textContent = `Vai junto: ${nItens(nC)} ${nC === 1 ? 'marcado' : 'marcados'}${nT ? `, ${nT} ${nT === 1 ? 'troféu' : 'troféus'}` : ''}${nK ? `, ${nK} ${nK === 1 ? 'contador' : 'contadores'} do 100%` : ''}${picks.size ? ` e a sua lista (${picks.size})` : ''}. No celular dá para juntar com o que já tem lá ou substituir.`;
    if (/^(localhost|127\.|\[::1\])/.test(location.hostname)) $('#qr-what').textContent += ' (Aviso: este link é do seu computador; no celular use o site publicado.)';
  } catch (e) {
    qrUrl = '';
    $('#qr-box').innerHTML = `<div class="qr-wait">Não deu para gerar o QR (${esc(e.message || 'erro')}). Use “Copiar código” e cole no celular.</div>`;
  }
}
async function receiveFromHash() {
  const m = /^#p=([01][\w-]+)$/.exec(location.hash);
  if (!m) return;
  history.replaceState(null, '', location.pathname + location.search);
  try { await importBackup(await decodeTransfer(m[1])); }
  catch (e) { toast(`Não deu para ler o progresso do QR: ${esc(e.message)}.`, { timeout: 7000 }); }
}

function renderAll() {
  renderCategories();
  renderPickPanel();
  updateRouteTarget();
  updatePlayerUI();
}

function openFromUrl() {
  const id = new URLSearchParams(location.search).get('item');
  if (id && db.itemById.has(id)) openItem(id, { fly: true });
}

// ---------------------------------------------------------------------------
// platina: categorias ligadas aos troféus (sem os milhares de pontos de veículos)
// ---------------------------------------------------------------------------
// A platina pede o A Long Road (100%), que exige 15 das 18 coleções de cartas
// (o "Don't Touch My Deck" pede só 3, então as 15 já cobrem). As 3 que sobram
// ficam de fora: as que ainda dão mais trabalho (mais cartas faltando e mais espalhadas).
function tourEstimate(pts) {
  // vizinho mais próximo em linha reta: basta para comparar as coleções entre si
  if (pts.length < 2) return 0;
  const left = pts.slice(1);
  let cur = pts[0], len = 0;
  while (left.length) {
    let bi = 0, bd = Infinity;
    for (let i = 0; i < left.length; i++) { const d = Math.hypot(left[i].x - cur.x, left[i].y - cur.y); if (d < bd) { bd = d; bi = i; } }
    len += bd; cur = left[bi]; left[bi] = left[left.length - 1]; left.pop();
  }
  return len;
}
function cardSetsToSkip() {
  const sets = groupCats('collectible_cards');
  const scored = sets.map((c) => {
    const seen = new Set(), pts = [];
    for (const it of db.itemsByCat.get(c) || []) {
      const k = keyOf(it);
      if (seen.has(k) || state.collected[k]) continue;
      seen.add(k); pts.push(it);
    }
    // cada carta custa uma parada (~20 s); o resto é o deslocamento entre elas
    return { c, left: pts.length, cost: pts.length * 400 + tourEstimate(pts) };
  });
  scored.sort((a, b) => b.cost - a.cost);
  return scored.slice(0, Math.max(0, sets.length - CARD_SETS_NEEDED)).filter((s) => s.left > 0).map((s) => s.c);
}
function platinumCats() {
  const set = new Set();
  for (const t of db.trophies?.lista || []) {
    for (const c of t.cats || []) if (db.catById.has(c)) set.add(c);
    for (const g of t.grupos || []) if (g !== 'vehicle_types') for (const c of groupCats(g)) set.add(c);
  }
  const skip = cardSetsToSkip();
  for (const c of skip) set.delete(c);
  return { set, skip };
}
let platReport = null;
let lazyReady = Promise.resolve();
async function showPlatinum() {
  // os aviões (troféu do VCIA) chegam com os veículos: espera eles para cortar certo
  if (!db.lazyLoaded) { toast('Carregando os veículos…', { timeout: 2000 }); await lazyReady.catch(() => {}); }
  const { set, skip } = platinumCats();
  const plan = planPlatinum({ db, keyOf, collected: state.collected, cats: set });
  platSkip = plan.skip;
  update({ platSkip: [...platSkip] });
  refreshItemSource();
  setVisible(set, { keepPlat: true });
  platReport = { sets: skip, report: plan.report };
  const n = routeCandidates().length ? new Set(routeCandidates().map(keyOf)).size : 0;
  toast(`🏆 Platina enxuta: <b>${nItens(n)}</b> que faltam, só o necessário. ${nf(platSkip.size)} que sobram ficaram de fora.`, {
    timeout: 9000, action: { label: 'Ver o que saiu', fn: showPlatReport },
  });
}
function showPlatReport() {
  if (!platReport) return;
  const { sets, report } = platReport;
  const li = [];
  if (sets.length) li.push(`<li><b>Cartas</b>: ${CARD_SETS_NEEDED} das 18 coleções (o 100% pede ${CARD_SETS_NEEDED}). Ficaram de fora: ${sets.map((c) => esc(db.catById.get(c).name)).join(', ')}.</li>`);
  for (const r of report) {
    if (!r.cut && r.keep + r.done >= r.total) continue;
    li.push(`<li><b>${esc(r.nome)}</b>: ${r.need >= r.total ? 'todos' : `${nf(r.need)} de ${nf(r.total)}`}${r.done ? ` (você já tem ${nf(r.done)})` : ''}. Na rota: ${nf(r.keep)}. <small>${esc(r.por)}</small></li>`);
  }
  $('#plat-list').innerHTML = li.join('') || '<li>Nada saiu: você já cortou o que dava.</li>';
  $('#plat').showModal();
}

// ---------------------------------------------------------------------------
// animais
// ---------------------------------------------------------------------------
const FAUNA_COLORS = ['#a3e635', '#f472b6', '#38bdf8', '#facc15', '#fb923c', '#c084fc', '#2dd4bf', '#f87171'];
let faunaJob = 0;
function setupFauna() {
  map.addSource('fauna', { type: 'geojson', data: emptyFC() });
  map.addLayer({
    id: 'fauna', type: 'circle', source: 'fauna',
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, 2.2, 13, 4, 17, 6],
      'circle-color': ['get', 'cl'], 'circle-opacity': 0.9,
      'circle-stroke-color': 'rgba(0,0,0,.65)', 'circle-stroke-width': 1,
    },
  }, 'items');
  map.on('click', 'fauna', (e) => {
    if (choosing || picking || itemAt(e.point)) return;
    const f = e.features[0].properties;
    new maplibregl.Popup({ offset: 8, maxWidth: '260px' }).setLngLat(e.lngLat)
      .setHTML(`<div class="pop"><div class="pop-cat">Animal</div><h3>${esc(f.n)}</h3><div class="pop-sub">Um dos ${nf(f.c)} pontos onde a espécie aparece. Fonte: GTAVIMap.</div></div>`).addTo(map);
  });
  $('#fauna-search').addEventListener('input', renderFaunaList);
  $('#fauna-list').addEventListener('change', (ev) => {
    const k = ev.target.dataset?.k;
    if (!k) return;
    const set = new Set(state.fauna || []);
    ev.target.checked ? set.add(k) : set.delete(k);
    update({ fauna: [...set] });
    renderFaunaList();
    updateFauna();
  });
  $('#fauna-clear').addEventListener('click', () => { update({ fauna: [] }); renderFaunaList(); updateFauna(); });
  if (state.fauna?.length) $('#fauna-box').open = true;
  renderFaunaList();
  updateFauna();
}
const faunaColor = (k) => FAUNA_COLORS[Math.max(0, (state.fauna || []).indexOf(k)) % FAUNA_COLORS.length];
function renderFaunaList() {
  const q = norm($('#fauna-search').value.trim());
  const on = new Set(state.fauna || []);
  const list = db.fauna.filter((s) => !q || norm(s.n).includes(q)).sort((a, b) => on.has(b.k) - on.has(a.k));
  $('#fauna-list').innerHTML = list.map((s) => `<label class="fauna-row"><input type="checkbox" data-k="${esc(s.k)}"${on.has(s.k) ? ' checked' : ''}><i style="background:${on.has(s.k) ? faunaColor(s.k) : 'transparent'}"></i><span>${esc(s.n)}</span><span class="count">${nf(s.c)}</span></label>`).join('') || '<p class="muted small">Nenhum animal com esse nome.</p>';
  $('#fauna-count').textContent = on.size ? `${on.size} no mapa` : `${db.fauna.length} espécies`;
}
async function updateFauna() {
  const job = ++faunaJob;
  const keys = state.fauna || [];
  const feats = [];
  try {
    for (const k of keys) {
      const sp = db.fauna.find((s) => s.k === k);
      if (!sp) continue;
      const pts = await loadFauna(k, './');
      for (let i = 0; i < pts.length; i += 2) {
        feats.push({ type: 'Feature', properties: { n: sp.n, c: sp.c, cl: faunaColor(k) }, geometry: { type: 'Point', coordinates: toLngLat(pts[i], pts[i + 1]) } });
      }
    }
  } catch (e) { toast('Não foi possível carregar os animais.'); console.warn(e); }
  if (job === faunaJob) map.getSource('fauna').setData({ type: 'FeatureCollection', features: feats });
}

// ---------------------------------------------------------------------------
// troféus
// ---------------------------------------------------------------------------
const TIPO = { platina: 'Platina', ouro: 'Ouro', prata: 'Prata', bronze: 'Bronze' };
const trofOpen = new Set(); // troféus conquistados com o passo a passo aberto
const trofClosed = new Set(); // pendentes que o usuário fechou
function setupTrophies() {
  const T = db.trophies;
  if (!T) { $('#tabbtn-trof').hidden = true; return; }
  $('#trof-aviso').textContent = T.aviso;
  $('#trof-fontes').innerHTML = 'Fontes: ' + T.fontes.map((f) => `<a href="${esc(f.url)}" target="_blank" rel="noopener">${esc(f.nome)}</a>`).join(', ') +
    '. Os nomes ficam em inglês, como no jogo; o passo a passo foi resumido em português a partir desses guias.';
  if (T.geral?.length) $('#trof-geral ul').innerHTML = T.geral.map((g) => `<li>${esc(g)}</li>`).join('');
  else $('#trof-geral').hidden = true;
  setSeg('#opt-trofview', state.trofView || 'rota');
  $('#opt-trofview').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-v]');
    if (!b) return;
    update({ trofView: b.dataset.v });
    setSeg('#opt-trofview', b.dataset.v);
    renderTrophies();
  });
  for (const [id, key] of [['#trof-pending', 'trofPending'], ['#trof-spoilers', 'trofSpoilers']]) {
    const el = $(id);
    el.checked = !!state[key];
    el.addEventListener('change', () => { update({ [key]: el.checked }); renderTrophies(); });
  }
  $('#trof-list').addEventListener('click', (ev) => {
    const card = ev.target.closest('[data-t]');
    if (!card) return;
    const t = T.lista.find((x) => x.id === card.dataset.t);
    if (ev.target.closest('.t-check')) {
      const got = { ...(state.trophies || {}) };
      if (got[t.id]) delete got[t.id]; else got[t.id] = Date.now();
      update({ trophies: got });
      renderTrophies();
    } else if (ev.target.closest('.t-map')) showTrophyOnMap(t);
    else if (ev.target.closest('.t-cem')) { showTab('prog'); $('#cem-card').scrollIntoView({ block: 'start' }); }
    else if (ev.target.closest('.t-reveal')) card.classList.remove('spoiler');
    else if (ev.target.closest('.t-more')) {
      const closed = card.classList.toggle('closed');
      const done = !!(state.trophies || {})[t.id];
      if (done) closed ? trofOpen.delete(t.id) : trofOpen.add(t.id);
      else closed ? trofClosed.add(t.id) : trofClosed.delete(t.id);
      ev.target.closest('.t-more').textContent = closed ? 'Ver o passo a passo' : 'Esconder o passo a passo';
    }
  });
  renderTrophies();
}
function trophyCard(t, got) {
  const done = !!got[t.id];
  const hide = t.oculto && !state.trofSpoilers && !done;
  const closed = done ? !trofOpen.has(t.id) : trofClosed.has(t.id);
  const onMap = t.cats?.length || t.grupos?.length || t.busca;
  const passos = t.passos || (t.dica ? [t.dica] : []);
  const meta = [t.quando && `📍 ${esc(t.quando)}`, t.tempo && `⏱ ${esc(t.tempo)}`].filter(Boolean).join('</span><span>');
  return `<article class="trof t-${t.tipo}${done ? ' done' : ''}${hide ? ' spoiler' : ''}${closed ? ' closed' : ''}" data-t="${esc(t.id)}">
    <button type="button" class="t-check" aria-pressed="${done}" aria-label="${done ? 'Desmarcar' : 'Marcar como conquistado'}">${done ? '✓' : ''}</button>
    <div class="t-body">
      <div class="t-head"><span class="t-name">${esc(t.nome)}</span><span class="t-tipo">${TIPO[t.tipo] || ''}</span></div>
      ${t.historia || t.oculto || t.perdivel ? `<div class="t-tags">${t.historia ? '<span>História</span>' : ''}${t.oculto ? '<span>Oculto</span>' : ''}${t.perdivel ? '<span class="warn">Pode ser perdível</span>' : ''}</div>` : ''}
      ${hide ? '<button type="button" class="link t-reveal">mostrar a descrição (spoiler)</button>' : ''}
      <div class="t-text"><p class="t-desc">${esc(t.desc)}</p>
      ${meta ? `<div class="t-meta"><span>${meta}</span></div>` : ''}
      ${passos.length ? `<ol class="t-passos">${passos.map((p) => `<li>${esc(p)}</li>`).join('')}</ol>` : ''}
      ${t.obs ? `<p class="t-obs"><b>Atenção:</b> ${esc(t.obs)}</p>` : ''}
      ${passos.length ? `<button type="button" class="link t-more">${closed ? 'Ver o passo a passo' : 'Esconder o passo a passo'}</button>` : ''}
      ${t.id === 'a-long-road' ? '<button type="button" class="link t-cem">Abrir a lista do 100%</button>' : ''}
      ${onMap ? '<button type="button" class="link t-map">Ver no mapa</button>' : ''}</div>
    </div></article>`;
}
function renderTrophies() {
  const T = db.trophies;
  if (!T) return;
  const got = state.trophies || {};
  const n = T.lista.filter((t) => got[t.id]).length;
  $('#trof-count').textContent = `${n}/${T.lista.length}`;
  $('#trof-bar').style.width = `${(100 * n) / T.lista.length}%`;
  const show = (t) => !state.trofPending || !got[t.id];
  const byId = new Map(T.lista.map((t) => [t.id, t]));
  const view = state.trofView || 'rota';
  let html = '';
  if (view === 'rota' && T.rota?.length) {
    html = T.rota.map((etapa, i) => {
      const all = etapa.trofeus.map((id) => byId.get(id)).filter(Boolean);
      const feitos = all.filter((t) => got[t.id]).length;
      const cards = all.filter(show).map((t) => trophyCard(t, got)).join('');
      return `<section class="trof-etapa"><h4><span class="num">${i + 1}</span>${esc(etapa.nome)}<small>${feitos}/${all.length} · ${esc(etapa.horas)}</small></h4>
        <p>${esc(etapa.texto)}</p><div class="meter thin"><i style="width:${(100 * feitos) / (all.length || 1)}%"></i></div></section>${cards}`;
    }).join('');
  } else {
    let list = T.lista.filter(show);
    if (view === 'rapidos') list = [...list].sort((a, b) => (a.min ?? 9999) - (b.min ?? 9999));
    html = list.map((t) => trophyCard(t, got)).join('');
  }
  $('#trof-list').innerHTML = html || '<p class="muted small">Você já marcou todos. 🏆</p>';
  if (state.trofPending && n === T.lista.length) $('#trof-list').innerHTML = '<p class="muted small">Você já marcou todos. 🏆</p>';
}
function showTrophyOnMap(t) {
  if (t.busca) {
    openPanel();
    const si = $('#search');
    si.value = t.busca;
    renderSearchResults();
    si.focus();
    return;
  }
  const set = new Set(t.cats || []);
  for (const g of t.grupos || []) for (const c of groupCats(g)) set.add(c);
  setVisible(set);
  toast(`Mostrando no mapa o que serve para <b>${esc(t.nome)}</b>.`);
  if (isMobile()) document.body.classList.remove('panel-open');
}

// ---------------------------------------------------------------------------
// fotos em tela cheia
// ---------------------------------------------------------------------------
let lb = { shots: [], i: 0, title: '' };
function openLightbox(shots, i, title) {
  lb = { shots, i, title };
  showLightboxPhoto();
  $('#lightbox').showModal();
}
function showLightboxPhoto() {
  $('#lightbox-img').src = `fotos/${lb.shots[lb.i]}`;
  $('#lightbox-img').alt = `Foto: ${lb.title}`;
  $('#lb-caption').textContent = `${lb.title}${lb.shots.length > 1 ? ` · ${lb.i + 1}/${lb.shots.length}` : ''} · foto: GTAVIMap`;
  $('#lb-prev').hidden = $('#lb-next').hidden = lb.shots.length < 2;
}
const lbStep = (d) => { lb.i = (lb.i + d + lb.shots.length) % lb.shots.length; showLightboxPhoto(); };
$('#lb-prev').addEventListener('click', () => lbStep(-1));
$('#lb-next').addEventListener('click', () => lbStep(1));
$('#lightbox').addEventListener('click', (ev) => { if (ev.target.id === 'lightbox' || ev.target.id === 'lightbox-img') $('#lightbox').close(); });
$('#lightbox').addEventListener('keydown', (ev) => {
  if (ev.key === 'ArrowLeft') lbStep(-1);
  if (ev.key === 'ArrowRight') lbStep(1);
});

init().catch((e) => console.error(e));
