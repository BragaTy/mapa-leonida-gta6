// Leitor mínimo de arquivos PMTiles v3 remotos (com pedidos HTTP Range).
// Formato: https://github.com/protomaps/PMTiles/blob/main/spec/v3/spec.md
import { gunzipSync } from 'node:zlib';

async function range(url, start, length, tries = 4) {
  for (let i = 1; ; i++) {
    try {
      const res = await fetch(url, { headers: { range: `bytes=${start}-${start + length - 1}`, 'user-agent': 'gta6-mapa-build' } });
      if (res.status !== 206 && res.status !== 200) throw new Error(`${res.status} em ${url}`);
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length !== length) throw new Error(`recebi ${buf.length} de ${length} bytes`);
      return buf;
    } catch (e) {
      if (i >= tries) throw e;
      await new Promise((r) => setTimeout(r, 1000 * i));
    }
  }
}

function varints(buf) {
  let pos = 0;
  return () => {
    let v = 0, mul = 1, b;
    do { b = buf[pos++]; v += (b & 0x7f) * mul; mul *= 128; } while (b & 0x80);
    return v;
  };
}

function readDir(buf) {
  const next = varints(buf);
  const n = next();
  const e = Array.from({ length: n }, () => ({}));
  let id = 0;
  for (const x of e) { id += next(); x.id = id; }
  for (const x of e) x.run = next();
  for (const x of e) x.len = next();
  e.forEach((x, i) => { const v = next(); x.off = v === 0 && i > 0 ? e[i - 1].off + e[i - 1].len : v - 1; });
  return e;
}

// id do tile (curva de Hilbert) -> [z, x, y]
export function tileIdToZxy(id) {
  let acc = 0;
  for (let z = 0; z < 27; z++) {
    const num = 4 ** z;
    if (acc + num > id) {
      let t = id - acc;
      const n = 2 ** z;
      let x = 0, y = 0;
      for (let s = 1; s < n; s *= 2) {
        const rx = Math.floor(t / 2) % 2;
        const ry = (t % 2) ^ rx;
        if (ry === 0) {
          if (rx === 1) { x = s - 1 - x; y = s - 1 - y; }
          [x, y] = [y, x];
        }
        x += s * rx; y += s * ry;
        t = Math.floor(t / 4);
      }
      return [z, x, y];
    }
    acc += num;
  }
  throw new Error('id inválido');
}

export async function openPMTiles(url) {
  const h = await range(url, 0, 127);
  if (h.toString('latin1', 0, 7) !== 'PMTiles' || h[7] !== 3) throw new Error('não é PMTiles v3');
  const u64 = (o) => Number(h.readBigUInt64LE(o));
  const head = {
    rootOff: u64(8), rootLen: u64(16), leafOff: u64(40), leafLen: u64(48), dataOff: u64(56), dataLen: u64(64),
    compression: h[97], tileType: h[99], minZoom: h[100], maxZoom: h[101],
    bounds: [h.readInt32LE(102) / 1e7, h.readInt32LE(106) / 1e7, h.readInt32LE(110) / 1e7, h.readInt32LE(114) / 1e7],
  };
  const unzip = (b) => (head.compression === 2 ? gunzipSync(b) : b);
  const root = readDir(unzip(await range(url, head.rootOff, head.rootLen)));
  const leaves = head.leafLen ? await range(url, head.leafOff, head.leafLen) : null;
  // lista de todos os tiles: {z, x, y, off, len} (off relativo à área de dados)
  const tiles = [];
  const walk = (entries) => {
    for (const e of entries) {
      if (e.run === 0) { walk(readDir(unzip(leaves.subarray(e.off, e.off + e.len)))); continue; }
      for (let k = 0; k < e.run; k++) {
        const [z, x, y] = tileIdToZxy(e.id + k);
        tiles.push({ z, x, y, off: e.off, len: e.len });
      }
    }
  };
  walk(root);
  return { head, tiles, read: (off, len) => range(url, head.dataOff + off, len) };
}
