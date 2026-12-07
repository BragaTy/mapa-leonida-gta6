// Grafo de estradas para calcular rotas "de carro".
//
// As linhas de data/basemap.json (roads.major/minor/track) ligam cruzamentos: o
// primeiro e o último ponto de cada linha são nós do grafo. Todas as vias são
// tratadas como mão dupla (no GTA ninguém respeita contramão…).
//
// Custo = tempo em segundos. Um item é "encaixado" no ponto de estrada mais próximo;
// o trecho fora da estrada (a pé ou off-road) usa a velocidade OFFROAD.

export const SPEEDS = {
  major: 32, // m/s ≈ 115 km/h
  minor: 20, // ≈ 72 km/h
  track: 11, // ≈ 40 km/h
  offroad: 6.5, // a pé / fora da estrada ≈ 23 km/h
};

const CELL = 100; // grade espacial para encaixe (metros)

function decode(flat) {
  const pts = new Int32Array(flat.length);
  let x = 0, y = 0;
  for (let i = 0; i < flat.length; i += 2) {
    x += flat[i]; y += flat[i + 1];
    pts[i] = x; pts[i + 1] = y;
  }
  return pts;
}

class MinHeap {
  constructor(cap = 1024) { this.k = new Float64Array(cap); this.v = new Int32Array(cap); this.n = 0; }
  push(key, val) {
    if (this.n === this.k.length) {
      const k = new Float64Array(this.n * 2); k.set(this.k); this.k = k;
      const v = new Int32Array(this.n * 2); v.set(this.v); this.v = v;
    }
    let i = this.n++;
    const K = this.k, V = this.v;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (K[p] <= key) break;
      K[i] = K[p]; V[i] = V[p]; i = p;
    }
    K[i] = key; V[i] = val;
  }
  pop() { // retorna o valor; a chave fica em this.lastKey
    const K = this.k, V = this.v;
    const topV = V[0]; this.lastKey = K[0];
    const n = --this.n;
    if (n > 0) {
      const key = K[n], val = V[n];
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && K[c + 1] < K[c]) c++;
        if (K[c] >= key) break;
        K[i] = K[c]; V[i] = V[c]; i = c;
      }
      K[i] = key; V[i] = val;
    }
    return topV;
  }
}

export class RoadGraph {
  constructor(basemap) {
    const nodeId = new Map();
    const node = (x, y) => {
      const key = x * 100003 + y; // inteiros em metros: chave única o bastante
      let id = nodeId.get(key);
      if (id === undefined) { id = nodeId.size; nodeId.set(key, id); }
      return id;
    };
    const geoms = [], eu = [], ev = [], elen = [], ecost = [], ecum = [];
    for (const cls of ['major', 'minor', 'track']) {
      const speed = SPEEDS[cls];
      for (const flat of basemap.roads[cls] || []) {
        const pts = decode(flat);
        const n = pts.length / 2;
        if (n < 2) continue;
        const cum = new Float64Array(n);
        for (let i = 1; i < n; i++) {
          cum[i] = cum[i - 1] + Math.hypot(pts[2 * i] - pts[2 * i - 2], pts[2 * i + 1] - pts[2 * i - 1]);
        }
        const len = cum[n - 1];
        if (len <= 0) continue;
        geoms.push(pts); ecum.push(cum); elen.push(len); ecost.push(len / speed);
        eu.push(node(pts[0], pts[1])); ev.push(node(pts[2 * n - 2], pts[2 * n - 1]));
      }
    }
    this.geoms = geoms; this.cum = ecum;
    this.eu = Int32Array.from(eu); this.ev = Int32Array.from(ev);
    this.elen = Float64Array.from(elen); this.ecost = Float64Array.from(ecost);
    const V = nodeId.size, E = geoms.length;
    this.V = V; this.E = E;

    // adjacência compacta (CSR)
    const deg = new Int32Array(V + 1);
    for (let e = 0; e < E; e++) { deg[this.eu[e] + 1]++; deg[this.ev[e] + 1]++; }
    for (let i = 0; i < V; i++) deg[i + 1] += deg[i];
    const fill = deg.slice(0, V);
    this.off = deg;
    this.adjN = new Int32Array(2 * E);
    this.adjE = new Int32Array(2 * E);
    for (let e = 0; e < E; e++) {
      const u = this.eu[e], v = this.ev[e];
      this.adjN[fill[u]] = v; this.adjE[fill[u]++] = e;
      this.adjN[fill[v]] = u; this.adjE[fill[v]++] = e;
    }

    // grade espacial de segmentos
    this.grid = new Map();
    for (let e = 0; e < E; e++) {
      const p = geoms[e];
      for (let s = 0; s < p.length / 2 - 1; s++) {
        const x0 = p[2 * s], y0 = p[2 * s + 1], x1 = p[2 * s + 2], y1 = p[2 * s + 3];
        const cx0 = Math.floor(Math.min(x0, x1) / CELL), cx1 = Math.floor(Math.max(x0, x1) / CELL);
        const cy0 = Math.floor(Math.min(y0, y1) / CELL), cy1 = Math.floor(Math.max(y0, y1) / CELL);
        for (let cx = cx0; cx <= cx1; cx++) for (let cy = cy0; cy <= cy1; cy++) {
          const k = cx * 65536 + cy;
          let arr = this.grid.get(k);
          if (!arr) this.grid.set(k, (arr = []));
          arr.push(e, s);
        }
      }
    }
    this.dist = new Float64Array(V);
    this.predE = new Int32Array(V);
    this.heap = new MinHeap(4096);
  }

  /** Ponto de estrada mais próximo de (x, y), até maxDist metros. */
  snap(x, y, maxDist = 2500) {
    const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
    let best = null, bd = Infinity;
    const maxR = Math.ceil(maxDist / CELL);
    for (let r = 0; r <= maxR; r++) {
      if (best && (r - 1) * CELL > bd) break;
      for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) {
        if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
        const arr = this.grid.get((cx + i) * 65536 + (cy + j));
        if (!arr) continue;
        for (let q = 0; q < arr.length; q += 2) {
          const e = arr[q], s = arr[q + 1], p = this.geoms[e];
          const x0 = p[2 * s], y0 = p[2 * s + 1], dx = p[2 * s + 2] - x0, dy = p[2 * s + 3] - y0;
          const l2 = dx * dx + dy * dy;
          let t = l2 ? ((x - x0) * dx + (y - y0) * dy) / l2 : 0;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          const px = x0 + t * dx, py = y0 + t * dy;
          const dd = Math.hypot(x - px, y - py);
          if (dd < bd) {
            bd = dd;
            const segLen = Math.sqrt(l2);
            best = { e, s, px, py, off: dd, along: this.cum[e][s] + t * segLen };
          }
        }
      }
    }
    if (!best || bd > maxDist) return null;
    const e = best.e, frac = best.along / this.elen[e];
    best.cu = frac * this.ecost[e];       // custo (s) até o nó u
    best.cv = (1 - frac) * this.ecost[e]; // custo (s) até o nó v
    best.offCost = best.off / SPEEDS.offroad;
    return best;
  }

  /** Dijkstra a partir de um ponto encaixado. Preenche this.dist e this.predE. */
  run(sn, targetNodes = null) {
    const { dist, predE, heap, off, adjN, adjE, ecost } = this;
    dist.fill(Infinity);
    predE.fill(-1);
    heap.n = 0;
    const u = this.eu[sn.e], v = this.ev[sn.e];
    dist[u] = sn.offCost + sn.cu; heap.push(dist[u], u);
    if (sn.offCost + sn.cv < dist[v]) { dist[v] = sn.offCost + sn.cv; heap.push(dist[v], v); }
    let remaining = targetNodes ? targetNodes.size : -1;
    const settled = targetNodes ? new Set() : null;
    while (heap.n) {
      const a = heap.pop();
      const da = heap.lastKey;
      if (da > dist[a]) continue;
      if (settled && targetNodes.has(a) && !settled.has(a)) {
        settled.add(a);
        if (--remaining === 0) break;
      }
      for (let k = off[a], end = off[a + 1]; k < end; k++) {
        const b = adjN[k], nd = da + ecost[adjE[k]];
        if (nd < dist[b]) { dist[b] = nd; predE[b] = adjE[k]; heap.push(nd, b); }
      }
    }
  }

  /** Custo (s) do ponto A ao ponto B usando o resultado do último run(A). */
  costTo(a, b) {
    const d = this.dist;
    let best = Math.min(d[this.eu[b.e]] + b.cu, d[this.ev[b.e]] + b.cv) + b.offCost;
    if (a.e === b.e) {
      best = Math.min(best, a.offCost + Math.abs(a.along - b.along) / this.elen[a.e] * this.ecost[a.e] + b.offCost);
    }
    return best;
  }

  /**
   * Geometria (array plano [x,y,...]) e metros do caminho por estrada de A até B.
   * a/b: {x, y, sn}. Retorna null se não houver caminho.
   */
  path(a, b) {
    const sa = a.sn, sb = b.sn;
    const out = [a.x, a.y];
    const push = (x, y) => {
      const n = out.length;
      if (out[n - 2] !== x || out[n - 1] !== y) out.push(x, y);
    };
    if (sa.e === sb.e) {
      const direct = sa.offCost + Math.abs(sa.along - sb.along) / this.elen[sa.e] * this.ecost[sa.e] + sb.offCost;
      this.run(sa, new Set([this.eu[sb.e], this.ev[sb.e]]));
      const viaNodes = Math.min(this.dist[this.eu[sb.e]] + sb.cu, this.dist[this.ev[sb.e]] + sb.cv) + sb.offCost;
      if (direct <= viaNodes) {
        push(sa.px, sa.py);
        const p = this.geoms[sa.e];
        if (sa.along < sb.along) for (let i = sa.s + 1; i <= sb.s; i++) push(p[2 * i], p[2 * i + 1]);
        else for (let i = sa.s; i > sb.s; i--) push(p[2 * i], p[2 * i + 1]);
        push(sb.px, sb.py); push(b.x, b.y);
        return { coords: out, metres: lengthOf(out) };
      }
    } else {
      this.run(sa, new Set([this.eu[sb.e], this.ev[sb.e]]));
    }
    const viaU = this.dist[this.eu[sb.e]] + sb.cu, viaV = this.dist[this.ev[sb.e]] + sb.cv;
    if (!Number.isFinite(Math.min(viaU, viaV))) return null;
    const endNode = viaU <= viaV ? this.eu[sb.e] : this.ev[sb.e];

    // reconstrói a sequência de arestas até o nó de origem
    const edges = [];
    let n = endNode, guard = 0;
    while (this.predE[n] >= 0 && guard++ < 1e6) {
      const e = this.predE[n];
      edges.push(e);
      n = this.eu[e] === n ? this.ev[e] : this.eu[e];
    }
    edges.reverse();
    const startNode = n;

    // trecho parcial em A: do ponto encaixado até startNode
    push(sa.px, sa.py);
    const pa = this.geoms[sa.e];
    if (startNode === this.eu[sa.e]) for (let i = sa.s; i >= 0; i--) push(pa[2 * i], pa[2 * i + 1]);
    else { const nA = pa.length / 2; for (let i = sa.s + 1; i < nA; i++) push(pa[2 * i], pa[2 * i + 1]); }

    // arestas completas
    let cur = startNode;
    for (const e of edges) {
      const p = this.geoms[e], cnt = p.length / 2;
      if (this.eu[e] === cur) { for (let i = 0; i < cnt; i++) push(p[2 * i], p[2 * i + 1]); cur = this.ev[e]; }
      else { for (let i = cnt - 1; i >= 0; i--) push(p[2 * i], p[2 * i + 1]); cur = this.eu[e]; }
    }

    // trecho parcial em B: de endNode até o ponto encaixado
    const pb = this.geoms[sb.e];
    if (endNode === this.eu[sb.e]) for (let i = 0; i <= sb.s; i++) push(pb[2 * i], pb[2 * i + 1]);
    else { const nB = pb.length / 2; for (let i = nB - 1; i > sb.s; i--) push(pb[2 * i], pb[2 * i + 1]); }
    push(sb.px, sb.py);
    push(b.x, b.y);
    return { coords: out, metres: lengthOf(out) };
  }
}

export function lengthOf(flat) {
  let s = 0;
  for (let i = 2; i < flat.length; i += 2) s += Math.hypot(flat[i] - flat[i - 2], flat[i + 1] - flat[i - 1]);
  return s;
}
