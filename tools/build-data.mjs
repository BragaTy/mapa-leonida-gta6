#!/usr/bin/env node
/**
 * Gera os arquivos de dados do mapa (pasta data/) a partir das fontes abertas.
 *
 *   node tools/baixar-midia.mjs   (antes, para ter as fotos e os ícones)
 *   node tools/build-data.mjs
 *
 * Fontes (veja CREDITOS.md):
 *  - Itens, nomes e textos em português, fotos e animais: GTAVIMap, de jeanropke
 *    (https://jeanropke.github.io/GTAVIMap/). Termos do site: "You may reuse the data
 *    collected by GTAVIMap, subject to the rights of the game's owners." O código do
 *    GTAVIMap não é usado.
 *  - Mapa vetorial (terra, vegetação, estradas, trilhas): Leonida Atlas (MIT),
 *    https://github.com/phall1/leonida-atlas.
 *
 * Os downloads ficam guardados em tools/.cache/. Apague essa pasta para pegar dados novos.
 * Requer Node.js 18 ou mais novo (usa fetch nativo). Não tem dependências.
 */
import { writeFile, mkdir, readdir } from 'node:fs/promises';
import { join, basename } from 'node:path';
import { ROOT, GTAVIMAP, gtavimapJSON, allDatasets, wildlifeSpecies, cached, pool } from './fonte.mjs';

const OUT = join(ROOT, 'data');
const ATLAS_REPO = 'phall1/leonida-atlas';
const ATLAS_RAW = (sha, path) => `https://raw.githubusercontent.com/${ATLAS_REPO}/${sha}/${path}`;
const METRES_PER_DEGREE = 111319.490793; // usado pelo Leonida Atlas nos GeoJSON

// ---------------------------------------------------------------------------
// Grupos, na ordem em que aparecem no painel. kind: o que o botão do item diz
// (col = coletado, done = feito, seen = visitado). Os nomes vêm do GTAVIMap em pt-BR.
// ---------------------------------------------------------------------------
const GROUPS = [
  { id: 'collectible_cards', kind: 'col', color: '#e11d48' },
  { id: 'exploration', kind: 'col', color: '#f59e0b' },
  { id: 'waink_locations', kind: 'col', color: '#fbbf24' },
  { id: 'stunts', kind: 'done', color: '#f97316' },
  { id: 'easter_eggs', kind: 'done', color: '#facc15', count: true },
  { id: 'missions', kind: 'done', color: '#60a5fa' },
  { id: 'random_encounters', kind: 'done', color: '#38bdf8', count: true },
  { id: 'illegal_operations', kind: 'done', color: '#eab308' },
  { id: 'racing', kind: 'done', color: '#a78bfa' },
  { id: 'activities', kind: 'done', color: '#818cf8' },
  { id: 'sports', kind: 'done', color: '#34d399' },
  { id: 'robberies', kind: 'done', color: '#22c55e' },
  { id: 'points_of_interest', kind: 'seen', color: '#94a3b8' },
  { id: 'locations', kind: 'seen', color: '#cbd5e1' },
  { id: 'style', kind: 'seen', color: '#f9a8d4' },
  { id: 'food_drink', kind: 'seen', color: '#fdba74' },
  { id: 'vehicles', kind: 'seen', color: '#5eead4' },
  // os pontos onde cada modelo de carro aparece, juntados por tipo de veículo
  { id: 'vehicle_types', name: 'Veículos por tipo', kind: 'seen', color: '#7dd3fc' },
];

// Cores das coleções de cartas (todas usam o mesmo blip do jogo)
const CARD_COLORS = {
  native_cards_jack_of_hearts: '#e11d48', native_cards_nine1nine: '#f97316', native_cards_delights: '#ec4899',
  native_cards_corkers: '#a855f7', native_cards_panic: '#ef4444', native_cards_pounders: '#f59e0b',
  native_cards_narcos: '#84cc16', native_cards_manatees: '#14b8a6', native_cards_flamingos: '#f472b6',
  native_cards_clubfutbol: '#22c55e', native_cards_wrath: '#6366f1', native_cards_swingers: '#0ea5e9',
  native_cards_penetrators: '#8b5cf6', native_cards_bywrestling: '#b45309', native_cards_hooker: '#d946ef',
  native_cards_ratface: '#78716c', native_cards_amhero: '#2563eb', native_cards_eduni: '#eab308',
};
const PALETTE = ['#f97316', '#22d3ee', '#a3e635', '#f472b6', '#facc15', '#818cf8', '#34d399', '#fb7185',
  '#60a5fa', '#c084fc', '#fbbf24', '#2dd4bf', '#e879f9', '#4ade80', '#38bdf8', '#fca5a5'];

// Nome de cada item quando o GTAVIMap não dá um (numerado na ordem do arquivo)
const ITEM_NAMES = {
  native_cocaine_flamingos: 'Flamingo', native_doubloons: 'Dobrão', native_scoop_containers: 'Contêiner Scoop',
  native_keypad_safes: 'Cofre', native_stunt_jumps: 'Salto', native_base_jumps: 'Base jump',
  native_knife_flights: 'Knife flight', native_under_bridges: 'Voo sob ponte', native_fishing_hotspots: 'Ponto de pesca',
};

// Nomes que a tradução do GTAVIMap deixou confusos
const NAME_FIX = {
  native_knife_flights: 'Voos de lado (knife flight)', native_under_bridges: 'Voos sob pontes',
  native_classified_souvenir_swimwear: 'Souvenires e roupas de banho (lojas)',
};

// Observações nossas, além das do GTAVIMap
const NOTES = {
  native_scoop_containers: 'Precisa da ferramenta de corte (Cut-Off Tool).',
};

// Ids de categoria das versões anteriores do mapa -> ids novos (para manter os filtros salvos)
const LEGACY = {
  'flamingos-cocaina': 'native_cocaine_flamingos', dobroes: 'native_doubloons', relogios: 'native_luxury_watches',
  'conteineres-scoop': 'native_scoop_containers', 'revistas-estilo': 'native_style_magazines',
  'revistas-tatuagem': 'native_tattoo_magazines', leituras: 'native_reading_collectibles', 'trocas-livros': 'native_book_swaps',
  'murais-1010': 'native_1010_murals', playlists: 'native_unique_playlists', subaquaticos: 'native_underwater_discoveries',
  'arte-lixo': 'native_ahol_street_art', 'waink-pontos': 'native_waink_landmarks', 'waink-curiosidades': 'native_waink_curiosities',
  'waink-esculturas': 'native_waink_sculptures', 'waink-peewees': 'native_waink_peewees_billboards',
  'waink-no-flusher': 'native_waink_no_flusher_tags', saltos: 'native_stunt_jumps', 'base-jumps': 'native_base_jumps',
  'knife-flights': 'native_knife_flights', 'sob-pontes': 'native_under_bridges', pesca: 'native_fishing_hotspots',
  'easter-eggs': '@easter_eggs', cofres: 'native_keypad_safes', 'portas-teclado': 'keypad_doors',
};
for (const k of Object.keys(CARD_COLORS)) LEGACY['cartas-' + k.replace('native_cards_', '').replace(/_/g, '-')] = k;

// ---------------------------------------------------------------------------

async function getJSON(url) {
  const res = await fetch(url, { headers: { 'user-agent': 'gta6-mapa-build' } });
  if (!res.ok) throw new Error(`${res.status} ao baixar ${url}`);
  return res.json();
}

const round1 = (n) => Math.round(n * 10) / 10;

function cardName(raw) {
  // "Lexi Campbell - Ouro" -> { name: "Lexi Campbell", variant: "Ouro" }
  const m = /^(.*?)\s+-\s+([^-]+)$/.exec(raw || '');
  return m ? { name: m[1].trim(), variant: m[2].trim() } : { name: raw || '', variant: '' };
}

// "O código do cofre é 7869." / "code: 1234"
const CODE_RE = /(?:c[óo]digo|code)\b[^.\d]{0,40}?(\d{3,8})\b/i;

// Douglas–Peucker (mantém primeiro e último ponto)
function simplify(pts, tol) {
  if (pts.length <= 2) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  const tol2 = tol * tol;
  while (stack.length) {
    const [a, b] = stack.pop();
    let maxD = -1, idx = -1;
    const [ax, ay] = pts[a], [bx, by] = pts[b];
    const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = pts[i];
      let t = len2 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
      t = Math.max(0, Math.min(1, t));
      const ex = ax + t * dx - px, ey = ay + t * dy - py;
      const d = ex * ex + ey * ey;
      if (d > maxD) { maxD = d; idx = i; }
    }
    if (maxD > tol2) { keep[idx] = 1; stack.push([a, idx], [idx, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

// Converte coordenadas do GeoJSON do Atlas (graus) para metros do jogo (inteiros)
const toMetres = (c) => [Math.round(c[0] * METRES_PER_DEGREE), Math.round(c[1] * METRES_PER_DEGREE)];

function dedupe(pts) {
  const out = [];
  for (const p of pts) {
    const q = out[out.length - 1];
    if (!q || q[0] !== p[0] || q[1] !== p[1]) out.push(p);
  }
  return out;
}

// [x0, y0, dx1, dy1, ...] — formato compacto (delta) usado em data/basemap.json
function encode(pts) {
  const out = [pts[0][0], pts[0][1]];
  for (let i = 1; i < pts.length; i++) out.push(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return out;
}

async function buildCollectibles() {
  console.log('• Lendo dados do GTAVIMap…');
  const pt = await gtavimapJSON('locales/pt.json');
  const en = await gtavimapJSON('locales/en.json');
  const t = (key, field) => pt[`base.${key}.${field}`] ?? en[`base.${key}.${field}`];
  const label = (k) => pt[k] ?? en[k] ?? t(k.replace(/^base\./, ''), 'name') ?? '';

  const regionsRaw = await gtavimapJSON('data/gtavi/regions.json');
  const districts = (regionsRaw.find((r) => r.key === 'districts')?.markers ?? []).map((m) => ({
    name: m.title, x: round1(m.x), y: round1(m.y), imp: m.importance || 'local',
  }));

  // fotos que já foram baixadas por tools/baixar-midia.mjs
  const photos = new Set(await readdir(join(ROOT, 'fotos')).catch(() => []));
  const photoName = (p) => basename(p).replace(/\.\w+$/, '.webp');
  let photoMissing = 0;

  // 1) junta as categorias de todos os arquivos (a mesma chave pode vir de vários)
  const datasets = await allDatasets();
  const cats = new Map();
  for (const ds of datasets) {
    for (const c of ds.data) {
      const isModel = c.key.startsWith('native_vehicle_model_') && c.group?.startsWith('native_vehicle_');
      const id = isModel ? c.group : c.key;
      let e = cats.get(id);
      if (!e) {
        e = { id, src: c, group: isModel ? 'vehicle_types' : c.group, markers: [], seen: new Set(), isVehicleClass: isModel };
        cats.set(id, e);
      }
      for (const k of ['icon', 'color', 'guide', 'collectible', 'collectionSize']) if (e.src[k] == null && c[k] != null) e.src = { ...e.src, [k]: c[k] };
      for (const m of c.markers || []) {
        if (m.hidden || e.seen.has(m.key)) continue;
        e.seen.add(m.key);
        e.markers.push({ m, model: isModel ? c.key : null, defaultDesc: ds.defaultDescriptionI18nKey, icon: m.icon || c.icon });
      }
    }
  }

  // 2) monta categorias e itens
  const groupIds = new Set(GROUPS.map((g) => g.id));
  const categories = [];
  const items = [];
  const lazyItems = {};
  const usedIcons = new Set();
  const colorIdx = new Map();
  for (const g of GROUPS) {
    const list = [...cats.values()].filter((e) => e.group === g.id && e.markers.length);
    if (g.id === 'vehicle_types') list.sort((a, b) => (t(a.id, 'name') || a.id).localeCompare(t(b.id, 'name') || b.id, 'pt'));
    for (const e of list) {
      const c = e.src;
      const name = NAME_FIX[e.id] || t(e.id, 'name') || e.id;
      const i0 = colorIdx.get(g.id) || 0;
      colorIdx.set(g.id, i0 + 1);
      const color = CARD_COLORS[e.id] || c.color || (g.id === 'collectible_cards' ? g.color : PALETTE[i0 % PALETTE.length]);
      const icon = e.isVehicleClass ? 'standout_vehicles_blip' : c.icon;
      if (icon) usedIcons.add(icon);
      const catItems = [];
      let n = 0;
      for (const { m, model, defaultDesc, icon: mIcon } of e.markers) {
        n++;
        const it = { id: m.key, c: e.id, x: round1(m.x), y: round1(m.y), z: round1(m.z ?? 0) };
        const raw = t(m.key, 'name') || m.title;
        if (g.id === 'collectible_cards') {
          const cn = cardName(raw);
          it.n = cn.name || `Carta ${n}`;
          if (cn.variant) it.v = cn.variant;
        } else if (model) {
          it.n = t(model, 'name') || 'Veículo';
        } else if (raw) {
          it.n = raw;
        } else {
          it.n = `${ITEM_NAMES[e.id] || name} ${n}`;
        }
        if (mIcon && mIcon !== icon) { it.i = mIcon; usedIcons.add(mIcon); }
        const desc = (m.descriptionI18nKey && t(m.descriptionI18nKey, 'desc')) || t(m.key, 'desc') || (defaultDesc && t(defaultDesc, 'desc')) || '';
        const hint = t(m.key, 'hint') || '';
        if (desc) it.d = desc.trim();
        if (hint) it.h = hint.trim();
        if (m.doorCode) it.code = String(m.doorCode);
        else {
          const code = CODE_RE.exec(hint) || CODE_RE.exec(desc);
          if (code) it.code = code[1];
        }
        const shots = [].concat(m.screenshot || []).map(photoName);
        const have = shots.filter((s) => photos.has(s));
        photoMissing += shots.length - have.length;
        if (have.length) it.f = have.length === 1 ? have[0] : have;
        if (m.checklist?.length) {
          const ck = m.checklist.flatMap((l) => (l.items || []).map((x) => x.label || label(x.labelI18nKey))).filter(Boolean);
          if (ck.length) it.ck = ck;
        }
        catItems.push(it);
      }
      // texto repetido em quase todos os itens vira observação da categoria
      const freq = new Map();
      for (const it of catItems) if (it.d) freq.set(it.d, (freq.get(it.d) || 0) + 1);
      const notes = [];
      if (NOTES[e.id]) notes.push(NOTES[e.id]);
      const catDesc = t(e.id, 'desc');
      if (catDesc) notes.push(catDesc.trim());
      for (const [txt, k] of freq) {
        if (k >= 3 && k >= catItems.length * 0.3) {
          if (!notes.includes(txt)) notes.push(txt);
          for (const it of catItems) if (it.d === txt) delete it.d;
        }
      }
      // Cartas que podem aparecer em mais de um lugar: "relatedMarkerKey" ou sufixo _02
      if (g.id === 'collectible_cards') {
        const byKey = new Map(catItems.map((i) => [i.id, i]));
        for (const { m } of e.markers) {
          const it = byKey.get(m.key);
          if (!it) continue;
          const base = /^(.*)_0\d$/.exec(m.key)?.[1];
          if (base && byKey.has(base)) { it.alt = base; byKey.get(base).alt = base; }
          if (m.relatedMarkerKey && byKey.has(m.relatedMarkerKey)) {
            const root = [m.key, m.relatedMarkerKey].sort()[0].replace(/_0\d$/, '');
            it.alt = root; byKey.get(m.relatedMarkerKey).alt = root;
          }
        }
      }
      const altGroups = new Set(catItems.filter((i) => i.alt).map((i) => i.alt));
      const unique = catItems.length - catItems.filter((i) => i.alt).length + altGroups.size;
      const cat = { id: e.id, group: g.id, name, color, icon, total: unique, markers: catItems.length };
      // a categoria de cada item fica implícita: os itens vão dentro da categoria
      for (const it of catItems) delete it.c;
      const counts = !!(c.collectible || g.count);
      if (counts) cat.count = 1;
      const kind = c.collectible ? 'col' : g.kind;
      if (kind !== 'col') cat.kind = kind;
      if (notes.length) cat.note = notes.join('\n\n');
      if (c.guide?.author) cat.guide = { author: c.guide.author, url: c.guide.url || '' };
      // os pontos dos veículos (a maior parte dos dados) vão num arquivo à parte,
      // carregado depois que o mapa abre
      if (g.id === 'vehicle_types') { cat.lazy = 'veiculos'; lazyItems[e.id] = catItems; }
      else cat.items = catItems;
      categories.push(cat);
      items.push(...catItems);
    }
  }
  const leftover = [...cats.values()].filter((e) => !groupIds.has(e.group) && e.markers.length);
  if (leftover.length) console.log(`  (fora do mapa: ${leftover.map((e) => `${e.id} [${e.group}]`).join(', ')})`);

  const groups = GROUPS.map((g) => {
    const out = { id: g.id, name: g.name || pt[`base.${g.id}.name`] || en[`base.${g.id}.name`] || g.id, color: g.color };
    if (g.kind !== 'col') out.kind = g.kind;
    return out;
  }).filter((g) => categories.some((c) => c.group === g.id));

  const legacy = {};
  for (const [old, id] of Object.entries(LEGACY)) {
    legacy[old] = id.startsWith('@') ? categories.filter((c) => c.group === id.slice(1)).map((c) => c.id) : [id];
  }

  // 3) animais: lista de espécies aqui, pontos em data/fauna/<espécie>.json
  console.log('• Animais…');
  const species = await wildlifeSpecies();
  await mkdir(join(OUT, 'fauna'), { recursive: true });
  const fauna = [];
  let faunaPts = 0;
  await pool(species, 4, async (s) => {
    let data;
    try {
      data = JSON.parse((await cached(`${GTAVIMAP}data/gtavi/wildlife/${s.key}.json`, `gtavimap/data/gtavi/wildlife/${s.key}.json`)).toString('utf8'));
    } catch (e) { console.log(`  sem pontos para ${s.key}: ${e.message}`); return; }
    const flat = [];
    for (const p of data.positions || []) flat.push(Math.round(p[0]), Math.round(p[1]));
    if (!flat.length) return;
    await writeFile(join(OUT, 'fauna', `${s.key}.json`), JSON.stringify(flat));
    fauna.push({ k: s.key, n: pt[`ui.wildlife.${s.key}`] || s.name, c: flat.length / 2 });
    faunaPts += flat.length / 2;
  });
  fauna.sort((a, b) => a.n.localeCompare(b.n, 'pt'));

  const out = {
    version: new Date().toISOString().slice(0, 10),
    credits: 'Dados, textos e fotos: GTAVIMap, de jeanropke (https://jeanropke.github.io/GTAVIMap/)',
    groups,
    categories,
    icons: [...usedIcons].sort(),
    fauna,
    legacy,
  };
  await writeFile(join(OUT, 'collectibles.json'), JSON.stringify(out));
  await writeFile(join(OUT, 'veiculos.json'), JSON.stringify({ version: out.version, items: lazyItems }));
  await writeFile(join(OUT, 'districts.json'), JSON.stringify(districts));
  const cardTotal = categories.filter((c) => c.group === 'collectible_cards').reduce((s, c) => s + c.total, 0);
  const withPhoto = items.filter((i) => i.f).length;
  console.log(`  ${items.length} itens em ${categories.length} categorias e ${groups.length} grupos (${cardTotal} cartas únicas).`);
  console.log(`  ${withPhoto} itens com foto${photoMissing ? `, ${photoMissing} fotos ainda não baixadas (rode tools/baixar-midia.mjs)` : ''}.`);
  console.log(`  ${fauna.length} espécies de animais, ${faunaPts} pontos. ${districts.length} distritos.`);
}

async function buildBasemap() {
  console.log('• Baixando mapa vetorial do Leonida Atlas…');
  let sha = 'HEAD';
  try {
    const info = await getJSON(`https://api.github.com/repos/${ATLAS_REPO}/commits/HEAD`);
    sha = info.sha;
  } catch { /* sem API: usa HEAD */ }
  const get = (f) => getJSON(ATLAS_RAW(sha, `public/basemap/${f}.geojson`));
  const [land, landcover, roads, paths] = await Promise.all([get('land'), get('landcover'), get('roads'), get('paths')]);

  const poly = (geom, tol) => geom.coordinates
    .map((ring) => simplify(dedupe(ring.map(toMetres)), tol))
    .filter((r) => r.length >= 4)
    .map(encode);
  const line = (coords, tol) => {
    const pts = simplify(dedupe(coords.map(toMetres)), tol);
    return pts.length >= 2 ? encode(pts) : null;
  };

  const out = {
    v: 1,
    source: `Leonida Atlas (MIT) ${sha.slice(0, 12)}`,
    land: land.features.map((f) => poly(f.geometry, 2)).filter((p) => p.length),
    landcover: {},
    roads: { major: [], minor: [], track: [] },
    paths: [],
  };
  for (const f of landcover.features) {
    const k = f.properties.kind;
    (out.landcover[k] ||= []).push(poly(f.geometry, 2));
  }
  for (const f of roads.features) {
    const l = line(f.geometry.coordinates, 1.5);
    if (l) (out.roads[f.properties.class] || out.roads.minor).push(l);
  }
  for (const f of paths.features) {
    const l = line(f.geometry.coordinates, 1.5);
    if (l) out.paths.push(l);
  }
  const json = JSON.stringify(out);
  await writeFile(join(OUT, 'basemap.json'), json);
  console.log(`  basemap.json: ${(json.length / 1e6).toFixed(2)} MB (Atlas ${sha.slice(0, 12)})`);
}

await mkdir(OUT, { recursive: true });
await buildCollectibles();
// o mapa vetorial muda pouco: só é refeito com --basemap
if (process.argv.includes('--basemap')) await buildBasemap();
console.log('Pronto. Arquivos em data/.');
