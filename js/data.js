// Carrega e indexa os dados do mapa.
export const db = {
  version: '',
  groups: [],
  categories: [],
  items: [],
  districts: [],
  icons: [],
  fauna: [],
  legacy: {},
  trophies: null,
  itemById: new Map(),
  catById: new Map(),
  groupById: new Map(),
  itemsByKey: new Map(), // chave de coleta -> itens (alternativas da mesma carta)
  itemsByCat: new Map(),
  lazyLoaded: false,
};

/** Chave usada no progresso: cartas com 2 locais possíveis contam como uma só. */
export const keyOf = (item) => item.alt || item.id;

export const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const getJSON = (url) => fetch(url).then((r) => { if (!r.ok) throw new Error(url.split('/').pop()); return r.json(); });

function nearestDistrict(x, y) {
  let best = '', bd = Infinity;
  for (const d of db.districts) {
    if (d.imp === 'major') continue;
    const dd = (d.x - x) ** 2 + (d.y - y) ** 2;
    if (dd < bd) { bd = dd; best = d.name; }
  }
  return best;
}

// descrições escritas para itens que vieram sem dica (data/descricoes.json)
let extraDesc = {};

function addItems(cat, list) {
  const arr = db.itemsByCat.get(cat.id);
  for (const it of list) {
    it.c = cat.id;
    if (!it.h && extraDesc[it.id]) { it.h = extraDesc[it.id]; it.hb = 1; }
    it.near = nearestDistrict(it.x, it.y);
    db.items.push(it);
    arr.push(it);
    db.itemById.set(it.id, it);
    const k = keyOf(it);
    if (!db.itemsByKey.has(k)) db.itemsByKey.set(k, []);
    db.itemsByKey.get(k).push(it);
    it._search = norm([it.n, it.v, cat.name, it.near, it.code, it.h].filter(Boolean).join(' '));
  }
}

export async function loadData(base = './') {
  const [col, districts, trophies, desc] = await Promise.all([
    getJSON(base + 'data/collectibles.json'),
    getJSON(base + 'data/districts.json').catch(() => []),
    getJSON(base + 'data/trofeus.json').catch(() => null),
    getJSON(base + 'data/descricoes.json').catch(() => null),
  ]);
  extraDesc = desc?.itens || {};
  db.version = col.version;
  db.groups = col.groups;
  db.categories = col.categories;
  db.districts = districts;
  db.icons = col.icons || [];
  db.fauna = col.fauna || [];
  db.legacy = col.legacy || {};
  db.trophies = trophies;
  for (const g of db.groups) { db.groupById.set(g.id, g); g.cats = []; }
  for (const c of db.categories) {
    db.catById.set(c.id, c);
    db.groupById.get(c.group)?.cats.push(c);
    db.itemsByCat.set(c.id, []);
  }
  for (const c of db.categories) if (c.items) { addItems(c, c.items); delete c.items; }
  return db;
}

/** Arquivos carregados depois que o mapa abre (pontos dos veículos). */
export async function loadLazy(base = './') {
  if (db.lazyLoaded) return false;
  const v = await getJSON(base + 'data/veiculos.json');
  for (const [id, list] of Object.entries(v.items)) {
    const cat = db.catById.get(id);
    if (cat) { cat.lazy = true; addItems(cat, list); }
  }
  db.lazyLoaded = true;
  return true;
}

/** Pontos de uma espécie: [x0, y0, x1, y1, ...] */
const faunaCache = new Map();
export function loadFauna(key, base = './') {
  if (!faunaCache.has(key)) faunaCache.set(key, getJSON(`${base}data/fauna/${key}.json`).catch((e) => { faunaCache.delete(key); throw e; }));
  return faunaCache.get(key);
}

export function displayName(it) {
  return it.v ? `${it.n} — ${it.v}` : it.n;
}

/** Busca simples: todas as palavras precisam aparecer. Colecionáveis primeiro. */
export function search(query, limit = 60) {
  const words = norm(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const first = [], rest = [];
  for (const it of db.items) {
    if (words.every((w) => it._search.includes(w))) {
      (db.catById.get(it.c).count ? first : rest).push(it);
      if (first.length >= limit) break;
    }
  }
  return first.concat(rest).slice(0, limit);
}
