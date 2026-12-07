// Conversão entre coordenadas do jogo (metros, x para leste, y para norte) e
// longitude/latitude do MapLibre.
//
// Os tiles do mapa do jogo vêm do GTAVIMap, numa grade Web Mercator padrão. A relação
// entre metros do jogo e pixels dessa grade foi medida comparando a imagem com o mapa
// anterior (gtadb.org) em 40 pontos espalhados (erro mediano < 1 m). PX_* são pixels
// globais no zoom 14 dessa grade.
const WORLD_PX = 4194304;          // pixels do mundo no zoom 14 (2^14 * 256)
const PX_X0 = 2091349.33, PX_PER_M_X = 0.66665318;
const PX_Y0 = 2089642.59, PX_PER_M_Y = 0.66668392;
// metros por pixel da tela no zoom 0 do MapLibre (mundo = 512 px no zoom 0)
export const METRES_PER_PX_Z0 = WORLD_PX / ((PX_PER_M_X + PX_PER_M_Y) / 2) / 512;

export function toLngLat(x, y) {
  const mx = (PX_X0 + x * PX_PER_M_X) / WORLD_PX;
  const my = (PX_Y0 - y * PX_PER_M_Y) / WORLD_PX;
  const lng = mx * 360 - 180;
  const lat = (360 / Math.PI) * Math.atan(Math.exp(Math.PI * (1 - 2 * my))) - 90;
  return [lng, lat];
}

export function fromLngLat(lng, lat) {
  const mx = (lng + 180) / 360;
  const my = (1 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / Math.PI) / 2;
  return [(mx * WORLD_PX - PX_X0) / PX_PER_M_X, (PX_Y0 - my * WORLD_PX) / PX_PER_M_Y];
}

// Limites do mapa jogável (com folga), em metros
export const BOUNDS = { minX: -11000, minY: -9500, maxX: 4000, maxY: 11000 };
export const INITIAL = { minX: -9700, minY: -8000, maxX: 2500, maxY: 9500 };

export function boundsLngLat(b) {
  return [toLngLat(b.minX, b.minY), toLngLat(b.maxX, b.maxY)];
}

export const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

export function formatDistance(m) {
  if (!Number.isFinite(m)) return '—';
  if (m < 1000) return `${Math.round(m)} m`;
  return `${(m / 1000).toLocaleString('pt-BR', { maximumFractionDigits: m < 10000 ? 1 : 0 })} km`;
}

export function formatDuration(s) {
  if (!Number.isFinite(s)) return '—';
  s = Math.max(0, Math.round(s));
  if (s < 60) return `${s} s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60), r = m % 60;
  return r ? `${h} h ${String(r).padStart(2, '0')} min` : `${h} h`;
}
