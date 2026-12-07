// Web Worker: calcula a rota sem travar a página.
import { solveRoute } from './tsp.js';
import { RoadGraph, SPEEDS } from './roadgraph.js';

export const AIR_SPEED = 55; // m/s ≈ 200 km/h (helicóptero)

let graphPromise = null;
function getGraph(url) {
  if (!graphPromise) {
    graphPromise = fetch(url)
      .then((r) => { if (!r.ok) throw new Error('Não foi possível carregar as estradas.'); return r.json(); })
      .then((bm) => new RoadGraph(bm));
  }
  return graphPromise;
}

const euclid = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

function post(msg, transfer) { self.postMessage(msg, transfer || []); }

async function buildMatrix(id, pts, mode, basemapUrl) {
  const m = pts.length;
  // Float32: metade da memória (5 mil pontos = ~100 MB); a precisão sobra para segundos
  const cost = new Float32Array(m * m);
  if (mode === 'air') {
    for (let i = 0; i < m; i++) for (let j = 0; j < m; j++) cost[i * m + j] = euclid(pts[i], pts[j]) / AIR_SPEED;
    return { cost, graph: null };
  }
  post({ type: 'progress', id, phase: 'graph', progress: 0 });
  const graph = await getGraph(basemapUrl);
  for (const p of pts) p.sn = graph.snap(p.x, p.y);
  let last = 0;
  for (let i = 0; i < m; i++) {
    const a = pts[i];
    if (a.sn) graph.run(a.sn);
    for (let j = 0; j < m; j++) {
      if (i === j) continue;
      const b = pts[j];
      let c = euclid(a, b) / SPEEDS.offroad;
      if (a.sn && b.sn) c = Math.min(c, graph.costTo(a.sn, b.sn));
      cost[i * m + j] = c;
    }
    const t = performance.now();
    if (t - last > 100) { last = t; post({ type: 'progress', id, phase: 'matrix', progress: (i + 1) / m }); }
  }
  // simetriza (vias de mão dupla, mas o encaixe pode gerar pequenas diferenças)
  for (let i = 0; i < m; i++) for (let j = i + 1; j < m; j++) {
    const v = Math.min(cost[i * m + j], cost[j * m + i]);
    cost[i * m + j] = cost[j * m + i] = v;
  }
  return { cost, graph };
}

function buildLegs(id, seq, mode, graph) {
  // seq: pontos em ordem (com o ponto de partida primeiro, se houver)
  const legs = [];
  let last = 0;
  for (let k = 0; k + 1 < seq.length; k++) {
    const a = seq[k], b = seq[k + 1];
    const straight = euclid(a, b);
    if (mode === 'air' || !graph || !a.sn || !b.sn) {
      legs.push({ coords: [a.x, a.y, b.x, b.y], metres: straight, seconds: straight / (mode === 'air' ? AIR_SPEED : SPEEDS.offroad), direct: true });
      continue;
    }
    graph.run(a.sn);
    const roadCost = graph.costTo(a.sn, b.sn);
    const directCost = straight / SPEEDS.offroad;
    if (directCost <= roadCost) {
      legs.push({ coords: [a.x, a.y, b.x, b.y], metres: straight, seconds: directCost, direct: true });
    } else {
      const p = graph.path(a, b);
      if (p) legs.push({ coords: p.coords, metres: p.metres, seconds: roadCost, direct: false });
      else legs.push({ coords: [a.x, a.y, b.x, b.y], metres: straight, seconds: directCost, direct: true });
    }
    const t = performance.now();
    if (t - last > 100) { last = t; post({ type: 'progress', id, phase: 'legs', progress: (k + 1) / (seq.length - 1) }); }
  }
  return legs;
}

self.onmessage = async (ev) => {
  const msg = ev.data;
  const { id } = msg;
  try {
    if (msg.type === 'solve') {
      // points: candidatos; groups: índices (alternativas); start: {x,y}|null
      const pts = msg.points.map((p) => ({ x: p.x, y: p.y }));
      const hasStart = !!msg.start;
      if (hasStart) pts.push({ x: msg.start.x, y: msg.start.y });
      const startIdx = hasStart ? pts.length - 1 : -1;
      const { cost, graph } = await buildMatrix(id, pts, msg.mode, msg.basemapUrl);
      const res = solveRoute({
        m: pts.length, cost, groups: msg.groups, start: startIdx, roundTrip: !!msg.roundTrip,
        timeMs: msg.timeMs ?? 1500,
        onProgress: (p) => post({ type: 'progress', id, phase: 'solve', progress: p.progress, cost: p.cost }),
      });
      const seq = [];
      if (hasStart) seq.push(pts[startIdx]);
      for (const i of res.order) seq.push(pts[i]);
      if (msg.roundTrip && seq.length > 1) seq.push(seq[0]);
      const legs = buildLegs(id, seq, msg.mode, graph);
      post({ type: 'result', id, order: res.order, legs });
    } else if (msg.type === 'legs') {
      const seq = msg.points.map((p) => ({ x: p.x, y: p.y }));
      let graph = null;
      if (msg.mode !== 'air') {
        graph = await getGraph(msg.basemapUrl);
        for (const p of seq) p.sn = graph.snap(p.x, p.y);
      }
      post({ type: 'result', id, legs: buildLegs(id, seq, msg.mode, graph) });
    }
  } catch (err) {
    post({ type: 'error', id, message: String(err && err.message || err) });
  }
};
