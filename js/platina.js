// Platina enxuta: quando um troféu ou o 100% pede só parte de uma categoria
// (ex.: 100 de 125 flamingos), a rota leva só o necessário, escolhendo os itens
// que menos desviam do caminho. O que não está nesta lista entra inteiro.
//
// need = quantos é preciso ter no total (os já coletados contam).
// near = só itens perto deste bairro (troféu num lugar específico).
export const CARD_SETS_NEEDED = 15; // A Long Road: 15 das 18 coleções de cartas

export const PLAT_REQ = [
  { nome: 'Acrobacias', grupo: 'stunts', need: 300, por: '100%: 300 de 397' },
  { nome: 'Flamingos de cocaína', cats: ['native_cocaine_flamingos'], need: 100, por: '100%: 100 de 125' },
  { nome: 'Tabelas de basquete', cats: ['native_world_basketball_hoops'], need: 90, por: '100%: 90 de 100' },
  { nome: 'Locais WAiNK', grupo: 'waink_locations', need: 100, por: 'You WAiNKer e 100%: 100 locais' },
  { nome: 'Lojas para assaltar', cats: ['native_region_convenience_stores', 'native_region_liquor_stores'], need: 50, por: '100%: 50 assaltos' },
  { nome: 'Desafios de corrida', cats: ['racing_challenges'], need: 10, por: '100%: ouro em 10 de 13' },
  { nome: 'Tesouros do Kenton', cats: ['native_kentons_treasures'], need: 5, por: '100%: 5 de 7' },
  { nome: 'Minigolfe', cats: ['native_minigolf_venues'], need: 2, por: '100%: 2 de 3' },
  { nome: 'Joalheria', cats: ['native_low_end_jewelry_stores', 'native_high_end_jewelry_stores', 'native_jewelry_stores_unclassified'], need: 1, por: 'Sneakthief: 1 roubo' },
  { nome: 'Bar em Ocean Beach', cats: ['native_region_bars'], need: 1, near: 'Ocean Beach', por: 'In the Beginning: um coquetel em Ocean Beach' },
  { nome: 'Avião no VCIA', cats: ['native_vehicle_planes'], need: 1, near: 'VCIA', por: 'Catch Me If You Can: decolar do VCIA' },
  { nome: 'Ponto de pesca', cats: ['native_fishing_hotspots'], need: 1, por: 'Master of None e Baited My Tackle: 1 pescaria' },
  { nome: 'Campo de golfe', cats: ['native_golf_courses'], need: 1, por: 'Master of None: 1 partida' },
  { nome: 'Fliperama', cats: ['native_world_arcade_machines'], need: 1, por: 'Master of None e Stick Fiddler: 1 jogo' },
  { nome: 'Loja de armas', cats: ['native_gun_stores'], need: 1, por: 'Fair Game e gastos: 1 loja' },
  { nome: 'Oficina', cats: ['native_mod_shops'], need: 1, por: 'Treat Yo Self: gastos' },
  { nome: 'Estúdio de tatuagem', cats: ['native_tattoos'], need: 1, por: 'Treat Yo Self: gastos' },
  { nome: 'Academia', cats: ['native_region_gyms'], need: 1, por: 'Personal Best: 1 academia' },
  { nome: "Pay 'n' Spray", cats: ['native_pay_n_spray'], need: 1, por: 'On the Spot: 10 registros no mesmo lugar' },
];

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * Decide o que fica de fora da platina.
 * @param {object} o
 * @param {object} o.db           banco de itens (itemsByCat, groupById)
 * @param {(it:object)=>string} o.keyOf
 * @param {object} o.collected    chave -> data
 * @param {Set<string>} o.cats    categorias da platina
 * @returns {{skip:Set<string>, report:object[]}}
 */
export function planPlatinum({ db, keyOf, collected, cats }) {
  const catsOf = (r) => (r.grupo ? (db.groupById.get(r.grupo)?.cats || []).map((c) => c.id) : r.cats).filter((c) => cats.has(c));
  // um ponto por chave ainda não coletada
  const alive = new Map();
  for (const c of cats) for (const it of db.itemsByCat.get(c) || []) {
    const k = keyOf(it);
    if (!collected[k] && !alive.has(k)) alive.set(k, it);
  }
  const skip = new Set();
  const report = [];
  const reqs = PLAT_REQ.map((r) => ({ ...r, pool: catsOf(r) })).filter((r) => r.pool.length);
  // primeiro os que cortam muito (definem o caminho), depois os que escolhem 1 ou 2
  reqs.sort((a, b) => b.need - a.need);

  for (const r of reqs) {
    const seen = new Set();
    let done = 0, total = 0;
    let cand = [];
    const far = [];
    for (const c of r.pool) for (const it of db.itemsByCat.get(c) || []) {
      const k = keyOf(it);
      if (seen.has(k)) continue;
      seen.add(k); total++;
      if (collected[k]) { done++; continue; }
      if (r.near && it.near !== r.near) far.push(k); else cand.push(k);
    }
    // nada perto do bairro pedido: vale qualquer um
    if (r.near && !cand.length) { cand = far.splice(0); }
    for (const k of far) { skip.add(k); alive.delete(k); }
    const need = Math.max(0, r.need - done);
    if (cand.length <= need) { report.push({ ...r, total, done, keep: cand.length, cut: far.length }); continue; }
    const keep = need === 0 ? new Set() : need * 2 <= cand.length ? pickNearest(cand, need, alive) : dropCostly(cand, cand.length - need, alive);
    let cut = far.length;
    for (const k of cand) if (!keep.has(k)) { skip.add(k); alive.delete(k); cut++; }
    report.push({ ...r, total, done, keep: keep.size, cut });
  }
  return { skip, report };
}

// escolhe poucos: os mais perto do resto da rota (um de cada vez, o novo também conta)
function pickNearest(cand, need, alive) {
  const pool = new Set(cand);
  const others = [];
  for (const [k, it] of alive) if (!pool.has(k)) others.push(it);
  const pts = cand.map((k) => alive.get(k));
  const best = pts.map((p) => {
    let d = Infinity;
    for (const o of others) { const v = dist(p, o); if (v < d) d = v; }
    return d;
  });
  const keep = new Set();
  const used = new Uint8Array(pts.length);
  for (let n = 0; n < need; n++) {
    let bi = -1;
    for (let i = 0; i < pts.length; i++) if (!used[i] && (bi < 0 || best[i] < best[bi])) bi = i;
    used[bi] = 1; keep.add(cand[bi]);
    for (let i = 0; i < pts.length; i++) if (!used[i]) { const v = dist(pts[i], pts[bi]); if (v < best[i]) best[i] = v; }
  }
  return keep;
}

// corta muitos: tira, um de cada vez, o que mais encurta o caminho ao sair
// (desvio = ir e voltar dos dois vizinhos mais próximos menos ligar os dois direto)
const KNN = 24;
function dropCostly(cand, count, alive) {
  const pts = [...alive.values()];
  const keyIdx = new Map([...alive.keys()].map((k, i) => [k, i]));
  const gone = new Uint8Array(pts.length);
  const ci = cand.map((k) => keyIdx.get(k));
  const out = new Set();
  // vizinhos mais próximos de cada candidato, calculados uma vez só
  const near = new Map();
  const nearestOf = (i) => {
    const p = pts[i];
    const best = [];
    for (let j = 0; j < pts.length; j++) {
      if (j === i || gone[j]) continue;
      const v = dist(p, pts[j]);
      if (best.length < KNN) { best.push([v, j]); if (best.length === KNN) best.sort((a, b) => a[0] - b[0]); }
      else if (v < best[KNN - 1][0]) { let k = KNN - 1; while (k > 0 && best[k - 1][0] > v) { best[k] = best[k - 1]; k--; } best[k] = [v, j]; }
    }
    if (best.length < KNN) best.sort((a, b) => a[0] - b[0]);
    near.set(i, best);
    return best;
  };
  for (const i of ci) nearestOf(i);
  for (let n = 0; n < count; n++) {
    let bi = -1, bs = -Infinity;
    for (const i of ci) {
      if (gone[i]) continue;
      let list = near.get(i);
      let j1 = -1, j2 = -1, d1 = Infinity, d2 = Infinity;
      for (const [v, j] of list) { if (gone[j]) continue; if (j1 < 0) { j1 = j; d1 = v; } else { j2 = j; d2 = v; break; } }
      if (j2 < 0 && list.length === KNN) {
        // a lista acabou (muitos vizinhos já saíram): refaz para este candidato
        list = nearestOf(i);
        j1 = list[0]?.[1] ?? -1; d1 = list[0]?.[0] ?? Infinity; j2 = list[1]?.[1] ?? -1; d2 = list[1]?.[0] ?? Infinity;
      }
      if (j1 < 0) continue;
      const s = j2 < 0 ? d1 : d1 + d2 - dist(pts[j1], pts[j2]);
      if (s > bs) { bs = s; bi = i; }
    }
    if (bi < 0) break;
    gone[bi] = 1;
    out.add(bi);
  }
  const keep = new Set();
  for (let t = 0; t < cand.length; t++) if (!out.has(ci[t])) keep.add(cand[t]);
  return keep;
}
