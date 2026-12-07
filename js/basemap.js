// Mapa-base: tiles do mapa do jogo (via GTAVIMap) e mapa vetorial leve
// (Leonida Atlas, MIT) que funciona também no tema claro/escuro.
import { toLngLat } from './geo.js';

function decodeLine(flat) {
  const out = new Array(flat.length / 2);
  let x = 0, y = 0;
  for (let i = 0, k = 0; i < flat.length; i += 2, k++) {
    x += flat[i]; y += flat[i + 1];
    out[k] = toLngLat(x, y);
  }
  return out;
}

const fc = (features) => ({ type: 'FeatureCollection', features });
const polygon = (rings, props = {}) => ({ type: 'Feature', properties: props, geometry: { type: 'Polygon', coordinates: rings.map(decodeLine) } });
const line = (flat, props = {}) => ({ type: 'Feature', properties: props, geometry: { type: 'LineString', coordinates: decodeLine(flat) } });

export async function loadBasemap(base = './') {
  const [bm, tiles] = await Promise.all([
    fetch(base + 'data/basemap.json').then((r) => r.json()),
    fetch(base + 'tiles/tiles.json').then((r) => (r.ok ? r.json() : null)).catch(() => null),
  ]);
  const landcover = [];
  for (const [kind, polys] of Object.entries(bm.landcover)) for (const p of polys) landcover.push(polygon(p, { kind }));
  const roads = [];
  for (const [cls, lines] of Object.entries(bm.roads)) for (const l of lines) roads.push(line(l, { cls }));
  return {
    tiles,
    geo: {
      land: fc(bm.land.map((p) => polygon(p))),
      landcover: fc(landcover),
      roads: fc(roads),
      paths: fc(bm.paths.map((l) => line(l))),
    },
  };
}

const THEMES = {
  dark: {
    water: '#0a1a2e', land: '#1b2433', urban: '#232d3d', vegetation: '#173022', sand: '#3a3324', wetland: '#163028',
    major: '#6b7a93', minor: '#3f4b5e', track: '#4b4a3c', path: '#52607a', casing: '#0e1522',
  },
  light: {
    water: '#9cd0e4', land: '#f1ede3', urban: '#e4dfd3', vegetation: '#cde3be', sand: '#efe0b5', wetland: '#bcd9c6',
    major: '#ffffff', minor: '#ffffff', track: '#d7cdb3', path: '#b9ae95', casing: '#c8bfae',
  },
};

// cor do mar nos tiles do jogo (o mar aberto não tem tile: o fundo aparece no lugar)
export const GAME_WATER = '#549cb4';
export const GAME_WATER_DARK = '#48869b'; // com o brilho reduzido do tema escuro

export function addBasemap(map, basemap) {
  const { geo, tiles } = basemap;
  if (tiles) {
    // limites do nível mais detalhado (os mais justos): evita pedir tiles que não existem
    const z0 = tiles.levels.find((l) => l.z === tiles.maxzoom) || tiles.levels[tiles.levels.length - 1];
    const n = 2 ** z0.z;
    const lng = (x) => (x / n) * 360 - 180;
    const lat = (y) => (180 / Math.PI) * Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n)));
    map.addSource('game-tiles', {
      type: 'raster',
      tiles: [new URL('tiles/', document.baseURI).href + '{z}/{x}/{y}.' + (tiles.format || 'jpg')],
      tileSize: 256,
      minzoom: tiles.minzoom,
      maxzoom: tiles.maxzoom,
      bounds: [lng(z0.minX), lat(z0.maxY + 1), lng(z0.maxX + 1), lat(z0.minY)],
      attribution: 'Imagem do mapa © Rockstar Games, via <a href="https://jeanropke.github.io/GTAVIMap/" target="_blank" rel="noopener">GTAVIMap</a>',
    });
  }
  map.addSource('bm-land', { type: 'geojson', data: geo.land, attribution: '<a href="https://github.com/phall1/leonida-atlas" target="_blank" rel="noopener">Leonida Atlas</a> (MIT) · <a href="https://map.gtadb.org" target="_blank" rel="noopener">gtadb.org</a> (CC BY 4.0)' });
  map.addSource('bm-landcover', { type: 'geojson', data: geo.landcover });
  map.addSource('bm-roads', { type: 'geojson', data: geo.roads });
  map.addSource('bm-paths', { type: 'geojson', data: geo.paths });

  const t = THEMES.dark;
  const vec = { visibility: 'none' };
  map.addLayer({ id: 'bm-land', type: 'fill', source: 'bm-land', layout: vec, paint: { 'fill-color': t.land, 'fill-antialias': true } });
  for (const kind of ['wetland', 'vegetation', 'sand', 'urban']) {
    map.addLayer({ id: `bm-lc-${kind}`, type: 'fill', source: 'bm-landcover', layout: vec, filter: ['==', ['get', 'kind'], kind], paint: { 'fill-color': t[kind], 'fill-opacity': 0.9 } });
  }
  map.addLayer({
    id: 'bm-paths', type: 'line', source: 'bm-paths', minzoom: 13, layout: vec,
    paint: { 'line-color': t.path, 'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 13, 0.6, 17, 2], 'line-dasharray': [2, 2] },
  });
  map.addLayer({
    id: 'bm-roads-track', type: 'line', source: 'bm-roads', minzoom: 11.5, layout: vec, filter: ['==', ['get', 'cls'], 'track'],
    paint: { 'line-color': t.track, 'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 12, 0.6, 17, 3], 'line-dasharray': [3, 2] },
  });
  map.addLayer({
    id: 'bm-roads-casing', type: 'line', source: 'bm-roads', minzoom: 12, layout: { ...vec, 'line-cap': 'round', 'line-join': 'round' }, filter: ['!=', ['get', 'cls'], 'track'],
    paint: {
      'line-color': t.casing,
      'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 12, ['match', ['get', 'cls'], 'major', 2.8, 1.6], 17, ['match', ['get', 'cls'], 'major', 13, 8]],
    },
  });
  map.addLayer({
    id: 'bm-roads-minor', type: 'line', source: 'bm-roads', minzoom: 10.5, layout: { ...vec, 'line-cap': 'round', 'line-join': 'round' }, filter: ['==', ['get', 'cls'], 'minor'],
    paint: { 'line-color': t.minor, 'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 11, 0.4, 13, 1.1, 17, 6] },
  });
  map.addLayer({
    id: 'bm-roads-major', type: 'line', source: 'bm-roads', layout: { ...vec, 'line-cap': 'round', 'line-join': 'round' }, filter: ['==', ['get', 'cls'], 'major'],
    paint: { 'line-color': t.major, 'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 9, 0.5, 12, 1.6, 17, 10] },
  });
  if (tiles) {
    // fica entre o solo e as ruas: no modo vetorial aparece apagado, só para mostrar
    // as casas e prédios (o Leonida Atlas não tem o contorno das construções)
    map.addLayer({ id: 'game-tiles', type: 'raster', source: 'game-tiles', layout: { visibility: 'none' }, paint: { 'raster-fade-duration': 150 } }, 'bm-paths');
  }
}

export const VECTOR_LAYERS = ['bm-land', 'bm-lc-wetland', 'bm-lc-vegetation', 'bm-lc-sand', 'bm-lc-urban', 'bm-paths', 'bm-roads-track', 'bm-roads-casing', 'bm-roads-minor', 'bm-roads-major'];

export function applyBasemap(map, kind, theme, hasTiles) {
  const useGame = kind === 'game' && hasTiles;
  const t = THEMES[theme === 'light' ? 'light' : 'dark'];
  for (const id of VECTOR_LAYERS) map.setLayoutProperty(id, 'visibility', useGame ? 'none' : 'visible');
  if (hasTiles) {
    const light = theme === 'light';
    map.setLayoutProperty('game-tiles', 'visibility', 'visible');
    if (useGame) {
      map.setPaintProperty('game-tiles', 'raster-opacity', 1);
      map.setPaintProperty('game-tiles', 'raster-brightness-min', 0);
      map.setPaintProperty('game-tiles', 'raster-brightness-max', light ? 1 : 0.86);
      map.setPaintProperty('game-tiles', 'raster-saturation', light ? 0 : -0.08);
      map.setPaintProperty('game-tiles', 'raster-contrast', 0);
    } else {
      // vetorial: imagem do jogo em cinza e suave, por baixo das ruas, para as casas aparecerem
      map.setPaintProperty('game-tiles', 'raster-opacity', light ? 0.6 : 0.8);
      map.setPaintProperty('game-tiles', 'raster-brightness-min', light ? 0.35 : 0.02);
      map.setPaintProperty('game-tiles', 'raster-brightness-max', light ? 1 : 0.62);
      map.setPaintProperty('game-tiles', 'raster-saturation', -1);
      map.setPaintProperty('game-tiles', 'raster-contrast', 0.3);
    }
  }
  map.setPaintProperty('background', 'background-color', useGame ? (theme === 'light' ? GAME_WATER : GAME_WATER_DARK) : t.water);
  map.setPaintProperty('bm-land', 'fill-color', t.land);
  for (const kind2 of ['wetland', 'vegetation', 'sand', 'urban']) map.setPaintProperty(`bm-lc-${kind2}`, 'fill-color', t[kind2]);
  map.setPaintProperty('bm-paths', 'line-color', t.path);
  map.setPaintProperty('bm-roads-track', 'line-color', t.track);
  map.setPaintProperty('bm-roads-casing', 'line-color', t.casing);
  map.setPaintProperty('bm-roads-minor', 'line-color', t.minor);
  map.setPaintProperty('bm-roads-major', 'line-color', t.major);
  return useGame;
}
