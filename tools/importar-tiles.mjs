#!/usr/bin/env node
/**
 * Baixa o mapa do jogo (imagem de dia, até o zoom 17) publicado pelo GTAVIMap e grava
 * em tiles/{z}/{x}/{y}.webp, mais tiles/tiles.json.
 *
 *   node tools/importar-tiles.mjs              (zoom 8 a 17, ~280 MB)
 *   node tools/importar-tiles.mjs --max-zoom 16   (~120 MB, menos nítido de perto)
 *
 * O arquivo de origem é um PMTiles (~280 MB). Ele é lido em blocos de 8 MB, um de cada
 * vez, para não pesar no servidor. Tiles de mar aberto (a mesma imagem repetida) não são
 * gravados: o fundo do mapa já tem a cor do mar.
 *
 * Os tiles seguem a mesma grade do GTAVIMap; js/geo.js converte as coordenadas do jogo
 * para essa grade (a calibração está explicada lá).
 */
import { mkdir, writeFile, rm, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { ROOT } from './fonte.mjs';
import { openPMTiles } from './pmtiles.mjs';

const URL_DAY = 'https://map-tiles.b-cdn.net/assets/gtavi/day.pmtiles';
const i = process.argv.indexOf('--max-zoom');
const MAXZ = i > 0 ? Number(process.argv[i + 1]) : 17;
const OUT = join(ROOT, 'tiles');
const TMP = join(ROOT, 'tiles-novos');

const p = await openPMTiles(URL_DAY);
const refs = new Map();
for (const t of p.tiles) refs.set(t.off, (refs.get(t.off) || 0) + 1);
// mar aberto: o mesmo conteúdo usado em vários lugares
const tiles = p.tiles.filter((t) => t.z <= MAXZ && refs.get(t.off) <= 3).sort((a, b) => a.off - b.off);
const ext = p.head.tileType === 3 ? 'webp' : p.head.tileType === 2 ? 'png' : 'jpg';
console.log(`${tiles.length} tiles (zoom ${p.head.minZoom}–${MAXZ}), formato ${ext}`);

await rm(TMP, { recursive: true, force: true });
const levels = new Map();
const CHUNK = 8 * 1024 * 1024;
let k = 0, bytes = 0;
const dirs = new Set();
while (k < tiles.length) {
  // junta tiles vizinhos num bloco só
  const start = tiles[k].off;
  let end = start, j = k;
  while (j < tiles.length && tiles[j].off + tiles[j].len - start <= CHUNK) { end = Math.max(end, tiles[j].off + tiles[j].len); j++; }
  if (j === k) { end = tiles[k].off + tiles[k].len; j = k + 1; }
  const buf = await p.read(start, end - start);
  for (; k < j; k++) {
    const t = tiles[k];
    const dir = join(TMP, String(t.z), String(t.x));
    if (!dirs.has(dir)) { await mkdir(dir, { recursive: true }); dirs.add(dir); }
    await writeFile(join(dir, `${t.y}.${ext}`), buf.subarray(t.off - start, t.off - start + t.len));
    bytes += t.len;
    const l = levels.get(t.z) || { z: t.z, minX: t.x, maxX: t.x, minY: t.y, maxY: t.y };
    l.minX = Math.min(l.minX, t.x); l.maxX = Math.max(l.maxX, t.x);
    l.minY = Math.min(l.minY, t.y); l.maxY = Math.max(l.maxY, t.y);
    levels.set(t.z, l);
  }
  console.log(`${k}/${tiles.length} tiles, ${Math.round(bytes / 1e6)} MB`);
}
await writeFile(join(TMP, 'tiles.json'), JSON.stringify({
  minzoom: p.head.minZoom, maxzoom: MAXZ, format: ext, background: '#549cb4',
  levels: [...levels.values()].sort((a, b) => a.z - b.z),
  attribution: 'Imagem do mapa © Rockstar Games, via GTAVIMap (jeanropke)',
}, null, 1));
await rm(OUT, { recursive: true, force: true });
await rename(TMP, OUT);
console.log(`Pronto: ${tiles.length} tiles, ${Math.round(bytes / 1e6)} MB em tiles/.`);
