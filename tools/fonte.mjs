// Acesso às fontes de dados (GTAVIMap) com cache local em tools/.cache/, para que
// rodar os scripts de novo não baixe tudo outra vez. Apague a pasta para atualizar.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const CACHE = join(ROOT, 'tools', '.cache');
export const GTAVIMAP = 'https://jeanropke.github.io/GTAVIMap/';
// fotos do GTAVIMap ficam neste CDN (o caminho vem do campo "screenshot" de cada item)
export const MEDIA = 'https://map-tiles.b-cdn.net/';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function fetchBuffer(url, tries = 3) {
  for (let i = 1; ; i++) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': 'gta6-mapa-build' } });
      if (res.status === 404) throw Object.assign(new Error(`404 em ${url}`), { notFound: true });
      if (!res.ok) throw new Error(`${res.status} ao baixar ${url}`);
      return Buffer.from(await res.arrayBuffer());
    } catch (e) {
      if (e.notFound || i >= tries) throw e;
      await sleep(800 * i);
    }
  }
}

/** Baixa uma vez e guarda em tools/.cache/<rel>. */
export async function cached(url, rel) {
  const file = join(CACHE, rel);
  try { return await readFile(file); } catch { /* não está no cache */ }
  const buf = await fetchBuffer(url);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, buf);
  return buf;
}

export const gtavimapJSON = async (path) => JSON.parse((await cached(GTAVIMAP + path, 'gtavimap/' + path)).toString('utf8'));

/** Lista de espécies de animais: fica embutida no JavaScript do GTAVIMap. */
export async function wildlifeSpecies() {
  const rel = 'gtavimap/wildlife-species.json';
  try { return JSON.parse(await readFile(join(CACHE, rel), 'utf8')); } catch { /* procura no site */ }
  const html = (await fetchBuffer(GTAVIMAP)).toString('utf8');
  const src = /<script type="module"[^>]*src="\.?\/?([^"]+\.js)"/.exec(html)?.[1];
  if (!src) throw new Error('Não achei o JavaScript principal do GTAVIMap');
  const js = (await fetchBuffer(GTAVIMAP + src)).toString('utf8');
  const m = /JSON\.parse\(`(\[\{"key":"[^`]*?"timedCount"[^`]*)`\)/.exec(js);
  if (!m) throw new Error('Não achei a lista de animais no JavaScript do GTAVIMap');
  const list = JSON.parse(m[1]);
  await mkdir(dirname(join(CACHE, rel)), { recursive: true });
  await writeFile(join(CACHE, rel), JSON.stringify(list));
  return list;
}

/** Roda fn em todos os itens, no máximo n ao mesmo tempo. */
export async function pool(items, n, fn) {
  let i = 0;
  const workers = Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++;
      await fn(items[idx], idx);
    }
  });
  await Promise.all(workers);
}

/** Todos os datasets do GTAVIMap (cada um é uma lista de categorias com marcadores). */
export async function allDatasets() {
  const manifest = await gtavimapJSON('data/datasets.json');
  const out = [];
  for (const d of manifest.datasets) {
    const data = await gtavimapJSON(d.path);
    if (Array.isArray(data)) out.push({ ...d, data });
  }
  return out;
}
