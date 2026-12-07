// Resolvedor do "problema do caixeiro-viajante" para a rota de coleta.
//
// Entrada: uma matriz de custos simétrica (tempo ou distância) entre M pontos,
// grupos de pontos alternativos (ex.: carta que pode estar em 2 lugares — basta
// visitar um), ponto de partida opcional e se a rota volta ao início.
//
// Algoritmo:
//  1. vizinho mais próximo para montar uma rota inicial;
//  2. busca local com 2-opt e Or-opt (listas de vizinhos + "don't look bits");
//  3. busca local iterada (ILS): pequenas perturbações "double bridge" seguidas de
//     nova busca local, guardando a melhor rota, até acabar o tempo;
//  4. para grupos com alternativas, escolhe o ponto que encaixa melhor e repete.
//
// Truque para caminho aberto: um nó fictício D é ligado ao início com custo 0 e a
// todo o resto com custo BIG. Toda rota válida paga BIG uma única vez, então o
// ciclo ótimo com D equivale ao caminho aberto ótimo que começa no ponto inicial.
// Sem ponto inicial, D custa 0 para todos e o caminho pode começar onde for melhor.

const BIG = 1e9;
const EPS = 1e-7;

export function mulberry32(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * @param {object} p
 * @param {number} p.m                 número de pontos na matriz
 * @param {Float32Array|Float64Array} p.cost  matriz m×m (custo i→j em cost[i*m+j])
 * @param {number[][]} p.groups        grupos de índices de pontos (visitar 1 de cada)
 * @param {number} [p.start=-1]        índice do ponto inicial (fora dos grupos) ou -1
 * @param {boolean} [p.roundTrip=false]
 * @param {number} [p.timeMs=1500]     tempo para a busca iterada
 * @param {(info:{phase:string, progress:number, cost:number})=>void} [p.onProgress]
 * @returns {{order:number[], cost:number}} order = pontos visitados (sem o inicial)
 */
export function solveRoute(p) {
  const { m, cost, groups } = p;
  const start = p.start ?? -1;
  const roundTrip = !!p.roundTrip;
  const timeMs = p.timeMs ?? 1500;
  const onProgress = p.onProgress || (() => {});
  const rnd = mulberry32(p.seed ?? 12345);
  const G = groups.length;
  if (G === 0) return { order: [], cost: 0 };

  // escolha inicial: em cada grupo, o candidato mais perto do início (ou o primeiro)
  const choice = groups.map((g) => {
    if (g.length === 1 || start < 0) return g[0];
    let best = g[0];
    for (const c of g) if (cost[start * m + c] < cost[start * m + best]) best = c;
    return best;
  });

  const hasStart = start >= 0;
  const hasDummy = !roundTrip;
  // nós do TSP: 0..G-1 = grupos, depois S (se houver) e D (se caminho aberto)
  const S = hasStart ? G : -1;
  const D = hasDummy ? G + (hasStart ? 1 : 0) : -1;
  const N = G + (hasStart ? 1 : 0) + (hasDummy ? 1 : 0);

  const pointOf = (i) => (i < G ? choice[i] : i === S ? start : -1);
  const d = new Float32Array(N * N); // Float32: rotas de até 5 mil itens sem estourar a memória
  function fillMatrix() {
    for (let i = 0; i < N; i++) {
      const pi = pointOf(i);
      for (let j = 0; j < N; j++) {
        let v;
        if (i === j) v = 0;
        else if (i === D || j === D) {
          const o = i === D ? j : i;
          v = hasStart ? (o === S ? 0 : BIG) : 0;
        } else v = cost[pi * m + pointOf(j)];
        d[i * N + j] = v;
      }
    }
  }
  fillMatrix();

  if (N <= 3) {
    const order = [];
    for (let i = 0; i < G; i++) order.push(choice[i]);
    return { order, cost: pathCost(order) };
  }

  // ---- listas de vizinhos ----
  const KN = Math.min(16, N - 1);
  const neigh = new Int32Array(N * KN);
  function buildNeighbours() {
    const bestD = new Float64Array(KN);
    const bestJ = new Int32Array(KN);
    for (let i = 0; i < N; i++) {
      const row = i * N;
      let cnt = 0;
      for (let j = 0; j < N; j++) {
        if (j === i) continue;
        const v = d[row + j];
        if (cnt === KN && v >= bestD[KN - 1]) continue;
        // inserção ordenada no top-K
        let k = cnt < KN ? cnt++ : KN - 1;
        while (k > 0 && bestD[k - 1] > v) { bestD[k] = bestD[k - 1]; bestJ[k] = bestJ[k - 1]; k--; }
        bestD[k] = v; bestJ[k] = j;
      }
      for (let k = 0; k < KN; k++) neigh[i * KN + k] = bestJ[k];
    }
  }
  buildNeighbours();

  // ---- rota inicial: vizinho mais próximo ----
  const tour = new Int32Array(N);
  const pos = new Int32Array(N);
  {
    const used = new Uint8Array(N);
    let cur = hasStart ? S : hasDummy ? D : 0;
    for (let k = 0; k < N; k++) {
      tour[k] = cur; used[cur] = 1;
      let best = -1, bd = Infinity;
      // primeiro tenta pelos vizinhos (rápido), senão varre tudo
      for (let q = 0; q < KN; q++) {
        const j = neigh[cur * KN + q];
        if (!used[j] && j !== D && d[cur * N + j] < bd) { bd = d[cur * N + j]; best = j; }
      }
      if (best < 0) {
        for (let j = 0; j < N; j++) if (!used[j] && j !== D && d[cur * N + j] < bd) { bd = d[cur * N + j]; best = j; }
      }
      if (best < 0 && hasDummy && !used[D]) best = D;
      cur = best;
      if (cur < 0) break;
    }
    for (let k = 0; k < N; k++) pos[tour[k]] = k;
  }

  const nextOf = (a) => tour[(pos[a] + 1) % N];
  const prevOf = (a) => tour[(pos[a] - 1 + N) % N];

  function tourCost() {
    let s = 0;
    for (let k = 0; k < N; k++) s += d[tour[k] * N + tour[(k + 1) % N]];
    return s;
  }

  // inverte o trecho do ciclo entre as posições i e j (inclusive, andando para frente)
  function reverse(i, j) {
    let len = ((j - i + N) % N) + 1;
    if (len * 2 > N) { const ni = (j + 1) % N; j = (i - 1 + N) % N; i = ni; len = N - len; }
    for (let k = 0; k < len >> 1; k++) {
      const a = tour[i], b = tour[j];
      tour[i] = b; pos[b] = i; tour[j] = a; pos[a] = j;
      i = (i + 1) % N; j = (j - 1 + N) % N;
    }
  }

  // ---- busca local ----
  const inQueue = new Uint8Array(N);
  const queue = [];
  const push = (v) => { if (!inQueue[v]) { inQueue[v] = 1; queue.push(v); } };

  function try2opt(a) {
    // sentido "próximo"
    let b = nextOf(a);
    let dab = d[a * N + b];
    for (let q = 0; q < KN; q++) {
      const c = neigh[a * KN + q];
      const dac = d[a * N + c];
      if (dac >= dab - EPS) break;
      const e = nextOf(c);
      if (c === b || e === a) continue;
      const delta = dac + d[b * N + e] - dab - d[c * N + e];
      if (delta < -EPS) {
        reverse(pos[b], pos[c]);
        push(a); push(b); push(c); push(e);
        return true;
      }
    }
    // sentido "anterior"
    b = prevOf(a);
    dab = d[b * N + a];
    for (let q = 0; q < KN; q++) {
      const c = neigh[a * KN + q];
      const dac = d[a * N + c];
      if (dac >= dab - EPS) break;
      const e = prevOf(c);
      if (c === b || e === a) continue;
      const delta = dac + d[b * N + e] - dab - d[e * N + c];
      if (delta < -EPS) {
        reverse(pos[c], pos[b]);
        push(a); push(b); push(c); push(e);
        return true;
      }
    }
    return false;
  }

  const segBuf = new Int32Array(3);
  const tmp = new Int32Array(N);
  function tryOrOpt(a) {
    for (let L = 1; L <= 3; L++) {
      if (N < L + 3) break;
      const p0 = pos[a];
      for (let k = 0; k < L; k++) segBuf[k] = tour[(p0 + k) % N];
      const s1 = segBuf[0], sL = segBuf[L - 1];
      const p = tour[(p0 - 1 + N) % N], nx = tour[(p0 + L) % N];
      const gain = d[p * N + s1] + d[sL * N + nx] - d[p * N + nx];
      if (gain <= EPS) continue;
      for (let end = 0; end < 2; end++) {
        const ref = end === 0 ? s1 : sL;
        for (let q = 0; q < KN; q++) {
          const c = neigh[ref * KN + q];
          if (d[ref * N + c] >= gain - EPS) break;
          // c não pode estar no segmento
          const offC = (pos[c] - p0 + N) % N;
          if (offC < L) continue;
          for (let side = 0; side < 2; side++) {
            // insere entre (c, e) com e = próximo de c (side 0) ou (e, c) com e = anterior (side 1)
            const e = side === 0 ? nextOf(c) : prevOf(c);
            const offE = (pos[e] - p0 + N) % N;
            if (offE < L) continue;
            const x = side === 0 ? c : e, y = side === 0 ? e : c; // aresta x→y
            const base = d[x * N + y];
            const add1 = d[x * N + s1] + d[sL * N + y] - base; // x→s1..sL→y
            const add2 = d[x * N + sL] + d[s1 * N + y] - base; // x→sL..s1→y
            const rev = add2 < add1;
            const add = rev ? add2 : add1;
            if (add < gain - EPS) {
              moveSegment(p0, L, x, rev);
              push(p); push(nx); push(s1); push(sL); push(x); push(y);
              return true;
            }
          }
        }
      }
    }
    return false;
  }

  function moveSegment(p0, L, after, rev) {
    // monta a rota sem o segmento, começando logo após ele, e insere depois de "after"
    let w = 0;
    for (let k = L; k < N; k++) {
      const v = tour[(p0 + k) % N];
      tmp[w++] = v;
      if (v === after) {
        if (rev) for (let s = L - 1; s >= 0; s--) tmp[w++] = segBuf[s];
        else for (let s = 0; s < L; s++) tmp[w++] = segBuf[s];
      }
    }
    for (let k = 0; k < N; k++) { tour[k] = tmp[k]; pos[tmp[k]] = k; }
  }

  function localSearch() {
    while (queue.length) {
      const a = queue.pop();
      inQueue[a] = 0;
      if (try2opt(a) || tryOrOpt(a)) push(a);
    }
  }

  function fullLocalSearch() {
    for (let i = N - 1; i >= 0; i--) push(tour[i]);
    localSearch();
  }

  // ---- perturbação: double bridge local ----
  function perturb() {
    if (N < 6) {
      // rotas minúsculas: troca dois nós de lugar
      const i = Math.floor(rnd() * N), j = Math.floor(rnd() * N);
      if (i === j) return;
      const a = tour[i], b = tour[j];
      tour[i] = b; pos[b] = i; tour[j] = a; pos[a] = j;
      push(a); push(b); push(prevOf(a)); push(nextOf(a)); push(prevOf(b)); push(nextOf(b));
      return;
    }
    const W = Math.min(N, 30 + Math.floor(rnd() * 70));
    const s = Math.floor(rnd() * N);
    // três cortes dentro da janela: A | B | C | resto  ->  A | C | B | resto
    const c = [1 + Math.floor(rnd() * (W - 1)), 1 + Math.floor(rnd() * (W - 1)), 1 + Math.floor(rnd() * (W - 1))].sort((x, y) => x - y);
    if (c[0] === c[1] || c[1] === c[2]) return;
    const at = (k) => tour[(s + k) % N];
    let w = 0;
    for (let k = 0; k < c[0]; k++) tmp[w++] = at(k);
    for (let k = c[1]; k < c[2]; k++) tmp[w++] = at(k);
    for (let k = c[0]; k < c[1]; k++) tmp[w++] = at(k);
    for (let k = c[2]; k < N; k++) tmp[w++] = at(k);
    const touched = [at(0), at(c[0] - 1), at(c[0]), at(c[1] - 1), at(c[1]), at(c[2] - 1), at(c[2] % N), at(N - 1)];
    for (let k = 0; k < N; k++) { tour[k] = tmp[k]; pos[tmp[k]] = k; }
    for (const v of touched) push(v);
  }

  // ---- escolher a melhor alternativa de cada grupo ----
  function reselect() {
    let changed = false;
    for (let gi = 0; gi < G; gi++) {
      const g = groups[gi];
      if (g.length < 2) continue;
      const a = prevOf(gi), b = nextOf(gi);
      const costTo = (node, pt) => {
        if (node === D) return hasStart ? BIG : 0;
        const pn = pointOf(node);
        return cost[pn * m + pt];
      };
      let best = choice[gi], bc = costTo(a, best) + costTo(b, best);
      for (const cand of g) {
        const v = costTo(a, cand) + costTo(b, cand);
        if (v < bc - EPS) { bc = v; best = cand; }
      }
      if (best !== choice[gi]) { choice[gi] = best; changed = true; }
    }
    if (changed) { fillMatrix(); buildNeighbours(); }
    return changed;
  }

  // ---- execução ----
  const t0 = now();
  onProgress({ phase: 'solve', progress: 0, cost: realCost(tourCost()) });
  fullLocalSearch();
  for (let r = 0; r < 4 && reselect(); r++) fullLocalSearch();

  let bestCost = tourCost();
  const best = Int32Array.from(tour);
  const hasAlt = groups.some((g) => g.length > 1);
  let iter = 0, lastReport = now();
  while (now() - t0 < timeMs) {
    perturb();
    localSearch();
    const c = tourCost();
    if (c < bestCost - EPS) {
      bestCost = c;
      best.set(tour);
    } else if (c > bestCost + EPS) {
      tour.set(best);
      for (let k = 0; k < N; k++) pos[tour[k]] = k;
    }
    iter++;
    if ((iter & 63) === 0) {
      const t = now();
      if (t - lastReport > 120) {
        lastReport = t;
        onProgress({ phase: 'solve', progress: Math.min(1, (t - t0) / timeMs), cost: realCost(bestCost) });
      }
      if (hasAlt && (iter & 1023) === 0) {
        tour.set(best); for (let k = 0; k < N; k++) pos[tour[k]] = k;
        if (reselect()) { fullLocalSearch(); bestCost = tourCost(); best.set(tour); }
      }
    }
  }
  tour.set(best);
  for (let k = 0; k < N; k++) pos[tour[k]] = k;
  if (hasAlt && reselect()) { fullLocalSearch(); }

  // ---- extrai o caminho ----
  let order = [];
  let k0, dir = 1;
  if (hasStart) {
    k0 = pos[S];
    if (hasDummy && nextOf(S) === D) dir = -1;
  } else if (hasDummy) {
    k0 = pos[D];
  } else {
    k0 = 0;
  }
  for (let k = 0; k < N; k++) {
    const v = tour[(k0 + dir * k + N * 2) % N];
    if (v < G) order.push(choice[v]);
  }
  onProgress({ phase: 'solve', progress: 1, cost: realCost(tourCost()) });
  return { order, cost: pathCost(order), iterations: iter };

  function realCost(c) { return hasStart && hasDummy ? c - BIG : c; }
  function pathCost(ord) {
    let s = 0, prev = hasStart ? start : -1;
    for (const v of ord) { if (prev >= 0) s += cost[prev * m + v]; prev = v; }
    if (roundTrip && ord.length) s += cost[ord[ord.length - 1] * m + (hasStart ? start : ord[0])];
    return s;
  }
}

function now() {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}
