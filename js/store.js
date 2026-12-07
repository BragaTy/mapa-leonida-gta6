// Estado salvo no navegador (localStorage): progresso, preferências e rota.
const KEY = 'bragaty-gta6-mapa:v1';
export const APP_ID = 'gta6-mapa-bragaty';

const DEFAULTS = {
  collected: {},            // chave do item -> data (ms) em que foi coletado
  visibleCats: null,        // null = padrão (só cartas)
  collapsedGroups: [],
  hideCollected: false,
  theme: 'dark',
  basemap: 'game',          // 'game' (tiles do jogo) | 'vector'
  labels: true,
  iconScale: 1,
  player: null,             // {x, y}
  followCollect: true,      // ao coletar, minha posição vira o item coletado
  keepAwake: true,          // seguindo a rota: tela não apaga (Wake Lock)
  // source: 'filters' (itens visíveis pelos filtros) | 'list' (só os itens da minha lista)
  routeOpts: { mode: 'road', start: 'player', roundTrip: false, quality: 'normal', source: 'filters' },
  trophies: {},             // id do troféu -> data (ms) em que foi marcado
  fauna: [],                // espécies de animais mostradas no mapa
  picks: [],                // minha lista: chaves dos itens escolhidos à mão para a rota
  counters: {},             // lista do 100%: id da meta -> número marcado à mão
  platSkip: [],             // platina enxuta: chaves que ficam de fora (só o necessário)
  route: null,
};

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return structuredClone(DEFAULTS);
    const s = JSON.parse(raw);
    // Versões antigas gravaram o fundo "vetorial" (sem as casas) a partir do backup.
    // Uma vez só, volta para o mapa do jogo; depois disso a escolha do usuário vale.
    if (!s.basemapFix) { s.basemap = 'game'; s.basemapFix = true; }
    return { ...structuredClone(DEFAULTS), ...s, routeOpts: { ...DEFAULTS.routeOpts, ...(s.routeOpts || {}) } };
  } catch {
    return structuredClone(DEFAULTS);
  }
}

export const state = load();
// true se este navegador já tinha progresso salvo antes de abrir a página
export const hadSaved = (() => { try { return !!localStorage.getItem(KEY); } catch { return false; } })();
const listeners = new Set();
let saveTimer = 0;

export function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { console.warn('Não foi possível salvar', e); }
  }, 150);
}

export function update(patch) {
  Object.assign(state, patch);
  save();
  for (const fn of listeners) fn(patch);
}

export function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }

// ----- exportar / importar -----
export function exportProgress() {
  return {
    app: APP_ID,
    version: 1,
    exportedAt: new Date().toISOString(),
    collected: state.collected,
    picks: state.picks,
    trophies: state.trophies,
    counters: state.counters,
    player: state.player,
    settings: {
      visibleCats: state.visibleCats, hideCollected: state.hideCollected, theme: state.theme,
      basemap: state.basemap, labels: state.labels, iconScale: state.iconScale,
      followCollect: state.followCollect, keepAwake: state.keepAwake, routeOpts: state.routeOpts,
    },
    route: state.route,
  };
}

/** Lê um backup. Aceita o formato deste app ou uma lista simples de IDs. */
export function parseBackup(json) {
  const data = typeof json === 'string' ? JSON.parse(json) : json;
  if (Array.isArray(data)) return { collected: Object.fromEntries(data.map((id) => [String(id), Date.now()])) };
  if (data && typeof data === 'object' && data.collected && typeof data.collected === 'object') {
    const collected = Array.isArray(data.collected)
      ? Object.fromEntries(data.collected.map((id) => [String(id), Date.now()]))
      : data.collected;
    const picks = Array.isArray(data.picks) ? data.picks.map(String) : undefined;
    const trophies = data.trophies && typeof data.trophies === 'object' ? data.trophies : undefined;
    const counters = data.counters && typeof data.counters === 'object' ? data.counters : undefined;
    return { collected, picks, trophies, counters, player: data.player, settings: data.settings, route: data.route };
  }
  throw new Error('Arquivo não reconhecido.');
}

export function applyBackup(b, mode) {
  const collected = mode === 'merge' ? { ...state.collected, ...b.collected } : { ...b.collected };
  const patch = { collected };
  if (b.trophies) patch.trophies = mode === 'merge' ? { ...state.trophies, ...b.trophies } : { ...b.trophies };
  if (b.counters) {
    // juntar: fica o maior de cada contador
    const c = mode === 'merge' ? { ...state.counters } : {};
    for (const [k, v] of Object.entries(b.counters)) if (Number.isFinite(+v)) c[k] = Math.max(c[k] || 0, +v);
    patch.counters = c;
  }
  if (b.picks) patch.picks = mode === 'merge' ? [...new Set([...(state.picks || []), ...b.picks])] : [...b.picks];
  if (mode !== 'merge') {
    if (b.settings) Object.assign(patch, b.settings);
    if (b.player !== undefined) patch.player = b.player;
    if (b.route !== undefined) patch.route = b.route;
  }
  update(patch);
}

export function resetProgress() {
  update({ collected: {}, trophies: {}, counters: {}, route: null });
}
