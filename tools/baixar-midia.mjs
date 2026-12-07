#!/usr/bin/env node
/**
 * Baixa as imagens usadas pelo mapa:
 *  - img/blips/<nome>.png: ícones (blips) do jogo, como o GTAVIMap os publica;
 *  - fotos/<nome>.webp: fotos de onde fica cada item, reduzidas para 1280 px de largura.
 *
 *   node tools/baixar-midia.mjs            (fotos e ícones)
 *   node tools/baixar-midia.mjs --icones   (só os ícones)
 *
 * As fotos são convertidas com o ffmpeg (precisa estar no PATH). Arquivos que já
 * existem são pulados, então dá para interromper e rodar de novo.
 * Depois rode tools/build-data.mjs para o mapa saber quais fotos existem.
 */
import { mkdir, stat, writeFile, unlink } from 'node:fs/promises';
import { join, basename } from 'node:path';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { ROOT, GTAVIMAP, MEDIA, fetchBuffer, allDatasets, pool } from './fonte.mjs';

const ICONS = join(ROOT, 'img', 'blips');
const PHOTOS = join(ROOT, 'fotos');
const WIDTH = 1280;
const QUALITY = 75;
const onlyIcons = process.argv.includes('--icones');

const exists = (f) => stat(f).then(() => true, () => false);

function ffmpeg(input, output) {
  return new Promise((resolve, reject) => {
    const p = spawn('ffmpeg', ['-v', 'error', '-y', '-i', input,
      '-vf', `scale='min(${WIDTH},iw)':-2:flags=lanczos`,
      '-c:v', 'libwebp', '-quality', String(QUALITY), '-compression_level', '6', output]);
    let err = '';
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(err || `ffmpeg saiu com ${code}`))));
  });
}

const datasets = await allDatasets();
const icons = new Set();
const photos = new Set();
for (const d of datasets) {
  for (const c of d.data) {
    if (c.icon) icons.add(c.icon);
    for (const m of c.markers || []) {
      if (m.hidden) continue;
      if (m.icon) icons.add(m.icon);
      // "screenshot" pode ser um caminho ou uma lista de caminhos
      for (const s of [].concat(m.screenshot || [])) photos.add(s);
    }
  }
}

await mkdir(ICONS, { recursive: true });
let iconNew = 0;
const iconFail = [];
await pool([...icons], 4, async (name) => {
  const out = join(ICONS, `${name}.png`);
  if (await exists(out)) return;
  try {
    await writeFile(out, await fetchBuffer(`${GTAVIMAP}images/icons/${name}.png`));
    iconNew++;
  } catch (e) { iconFail.push(`${name}: ${e.message}`); }
});
console.log(`Ícones: ${icons.size} no total, ${iconNew} baixados agora.`);
if (iconFail.length) console.log('  falharam:\n  ' + iconFail.join('\n  '));
if (onlyIcons) process.exit(0);

await mkdir(PHOTOS, { recursive: true });
const list = [...photos];
let done = 0, fresh = 0;
const fail = [];
await pool(list, 4, async (path) => {
  const out = join(PHOTOS, basename(path).replace(/\.\w+$/, '.webp'));
  if (!(await exists(out))) {
    const tmp = join(tmpdir(), `gta6-foto-${process.pid}-${basename(path)}`);
    try {
      await writeFile(tmp, await fetchBuffer(MEDIA + path));
      await ffmpeg(tmp, out);
      fresh++;
    } catch (e) {
      fail.push(`${path}: ${e.message.split('\n')[0]}`);
    } finally {
      await unlink(tmp).catch(() => {});
    }
  }
  done++;
  if (done % 50 === 0 || done === list.length) console.log(`Fotos: ${done}/${list.length} (${fresh} novas)`);
});
console.log(`Fotos: ${list.length} no total, ${fresh} baixadas agora, ${fail.length} falharam.`);
if (fail.length) console.log('  ' + fail.join('\n  '));
