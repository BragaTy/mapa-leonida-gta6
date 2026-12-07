// Lado da página do cálculo de rota: prepara os pontos, chama o worker e devolve a
// rota pronta para desenhar.
import { db, keyOf } from '../data.js';

export const STOP_OVERHEAD = { road: 20, air: 35 }; // segundos por parada (parar, pegar, voltar)
export const QUALITY_MS = { fast: 600, normal: 2500, max: 9000 };
export const MAX_ROUTE = 5000; // itens por rota (a platina passa de 2 mil)

/** Tempo de otimização: cresce com o tamanho da rota (até 4×), no máximo 30 s. */
export function qualityMs(quality, n) {
  const base = QUALITY_MS[quality] ?? QUALITY_MS.normal;
  return Math.min(30000, Math.round(base * Math.min(4, Math.max(1, n / 1000))));
}
/** Estimativa total em segundos (medir as estradas leva ~1,6 ms por item). */
export function estimateSeconds(quality, n, mode) {
  return qualityMs(quality, n) / 1000 + (mode === 'air' ? n * n * 2e-8 : n * 0.0016);
}

let worker = null;
let seq = 0;
const pending = new Map();

function getWorker() {
  if (!worker) {
    worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = (ev) => {
      const msg = ev.data;
      const job = pending.get(msg.id);
      if (!job) return;
      if (msg.type === 'progress') job.onProgress?.(msg);
      else if (msg.type === 'result') { pending.delete(msg.id); job.resolve(msg); }
      else if (msg.type === 'error') { pending.delete(msg.id); job.reject(new Error(msg.message)); }
    };
    worker.onerror = (e) => {
      for (const job of pending.values()) job.reject(new Error(e.message || 'Erro no cálculo da rota'));
      pending.clear();
      worker = null;
    };
  }
  return worker;
}

const basemapUrl = () => new URL('data/basemap.json', document.baseURI).href;

function call(msg, onProgress) {
  const id = ++seq;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject, onProgress });
    getWorker().postMessage({ ...msg, id, basemapUrl: basemapUrl() });
  });
}

/** Cancela cálculos em andamento (encerra o worker). */
export function cancelRoute() {
  if (worker) { worker.terminate(); worker = null; }
  for (const job of pending.values()) job.reject(new Error('cancelado'));
  pending.clear();
}

/**
 * Calcula a melhor rota.
 * @param {object[]} items  itens a visitar (alternativas da mesma carta são agrupadas)
 * @param {object} opts     { mode: 'road'|'air', start: {x,y}|null, roundTrip, quality }
 */
export async function planRoute(items, opts, onProgress) {
  // agrupa alternativas (mesma chave de coleta)
  const byKey = new Map();
  for (const it of items) {
    const k = keyOf(it);
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k).push(it);
  }
  const points = [], groups = [];
  for (const list of byKey.values()) {
    groups.push(list.map((it) => { points.push(it); return points.length - 1; }));
  }
  const res = await call({
    type: 'solve',
    points: points.map((p) => ({ x: p.x, y: p.y })),
    groups,
    start: opts.start ? { x: opts.start.x, y: opts.start.y } : null,
    roundTrip: !!opts.roundTrip,
    mode: opts.mode,
    timeMs: qualityMs(opts.quality, groups.length),
  }, onProgress);
  const ids = res.order.map((i) => points[i].id);
  return {
    ids,
    mode: opts.mode,
    roundTrip: !!opts.roundTrip,
    start: opts.start ? { x: opts.start.x, y: opts.start.y } : null,
    legs: res.legs,
    createdAt: Date.now(),
  };
}

/** Recalcula só a geometria dos trechos (ex.: depois de recarregar a página). */
export async function computeLegs(route, onProgress) {
  const pts = [];
  if (route.start) pts.push(route.start);
  for (const id of route.ids) { const it = db.itemById.get(id); if (it) pts.push({ x: it.x, y: it.y }); }
  if (route.roundTrip && pts.length > 1) pts.push(pts[0]);
  const res = await call({ type: 'legs', points: pts, mode: route.mode }, onProgress);
  return res.legs;
}
