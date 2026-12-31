/* 背景工作：下載並解開預覽檔、依視線遠近排序高斯點。畫面因此不會卡住。
   格式說明見 tools/ivw_format.py */
'use strict';

const sets = [null, null];          // 0＝場域或主體，1＝放進場域的車
const f1 = new Float32Array(1), u1 = new Uint32Array(f1.buffer);

function half(v) {
  f1[0] = v;
  const x = u1[0], s = (x >> 16) & 0x8000, e = ((x >> 23) & 255) - 112, m = (x >> 13) & 1023;
  return e <= 0 ? s : e > 30 ? s | 0x7bff : s | (e << 10) | m;
}

async function download(url, onProgress) {
  const r = await fetch(url);
  if (!r.ok) throw new Error('找不到檔案 ' + url.split('/').slice(-3).join('/') + '（' + r.status + '）');
  const total = +r.headers.get('Content-Length') || 0;
  if (!r.body || !total) return new Uint8Array(await r.arrayBuffer());
  const out = new Uint8Array(total), rd = r.body.getReader();
  let at = 0, last = 0;
  for (;;) {
    const { done, value } = await rd.read();
    if (done) break;
    if (at + value.length > total) throw new Error('檔案大小不符');
    out.set(value, at);
    at += value.length;
    if (at - last > total / 50) { last = at; onProgress(at / total, total); }
  }
  if (at !== total) throw new Error('下載中斷');
  return out;
}

function parse(u) {
  const dv = new DataView(u.buffer, u.byteOffset);
  const magic = String.fromCharCode(...u.subarray(0, 4)), len = dv.getUint32(4, true);
  return { magic, head: JSON.parse(new TextDecoder().decode(u.subarray(8, 8 + len))), at: 8 + len };
}

function splat(u) {
  const { head: D, at } = parse(u), n = D.n, h = Math.ceil(n / 1024);
  const dv = new DataView(u.buffer, u.byteOffset + at), b = u.subarray(at);
  const P = new Float32Array(n * 3), X = new Uint32Array(2048 * h * 4), Xf = new Float32Array(X.buffer);
  const s0 = n * 6, c0 = n * 9, q0 = n * 13, p0 = n * 17;
  const E = new Float32Array(256), H = new Uint32Array(32 * 256);
  for (let i = 0; i < 256; i++) E[i] = Math.exp(D.s0 + i / 255 * D.s1);
  for (let i = 0; i < n; i++) {
    const o = (i >> 10) * 8192 + (i & 1023) * 8;
    for (let k = 0; k < 3; k++) Xf[o + k] = P[3 * i + k] = D.lo[k] + dv.getUint16(6 * i + 2 * k, true) / 65535 * D.sz[k];
    X[o + 3] = dv.getUint32(c0 + 4 * i, true);
    const a = E[b[s0 + 3 * i]], c = E[b[s0 + 3 * i + 1]], d = E[b[s0 + 3 * i + 2]];
    let w = b[q0 + 4 * i] - 128, x = b[q0 + 4 * i + 1] - 128, y = b[q0 + 4 * i + 2] - 128, z = b[q0 + 4 * i + 3] - 128;
    const l = 1 / (Math.hypot(w, x, y, z) || 1);
    w *= l; x *= l; y *= l; z *= l;
    const m0 = (1 - 2 * (y * y + z * z)) * a, m1 = 2 * (x * y - w * z) * c, m2 = 2 * (x * z + w * y) * d,
      m3 = 2 * (x * y + w * z) * a, m4 = (1 - 2 * (x * x + z * z)) * c, m5 = 2 * (y * z - w * x) * d,
      m6 = 2 * (x * z - w * y) * a, m7 = 2 * (y * z + w * x) * c, m8 = (1 - 2 * (x * x + y * y)) * d;
    // 遠景的點很大，超過半精度能存的範圍：先縮小 4^k 倍，倍數記在編號後面，畫的時候再放大
    let v = Math.max(m0 * m0 + m1 * m1 + m2 * m2, m3 * m3 + m4 * m4 + m5 * m5, m6 * m6 + m7 * m7 + m8 * m8), k4 = 0, g = 1e4;
    while (v > 6) { v /= 4; g /= 4; k4++; }
    X[o + 4] = half(g * (m0 * m0 + m1 * m1 + m2 * m2)) | half(g * (m0 * m3 + m1 * m4 + m2 * m5)) << 16;
    X[o + 5] = half(g * (m0 * m6 + m1 * m7 + m2 * m8)) | half(g * (m3 * m3 + m4 * m4 + m5 * m5)) << 16;
    X[o + 6] = half(g * (m3 * m6 + m4 * m7 + m5 * m8)) | half(g * (m6 * m6 + m7 * m7 + m8 * m8)) << 16;
    X[o + 7] = b[p0 + i] | k4 << 8;
    H[(b[p0 + i] & 31) * 256 + ((b[c0 + 4 * i] + b[c0 + 4 * i + 1] + b[c0 + 4 * i + 2]) / 3 | 0)]++;
  }
  // 每個零件的代表亮度（由暗到亮排，第 65% 的那一點），整個零件上色時用
  D.lum = Array.from({ length: 32 }, (_, k) => {
    const h1 = H.subarray(k * 256, k * 256 + 256), half65 = h1.reduce((a, v) => a + v, 0) * .65;
    let a = 0, j = 0;
    while (j < 255 && (a += h1[j]) < half65) j++;
    return Math.max(.08, j / 255);
  });
  return { D, P, X, n, h };
}

function mesh(u) {
  const { magic, head: D, at } = parse(u), n = D.n || D.nv, P = new Float32Array(n * 3);
  const base = u.byteOffset + at, q = new Uint16Array(u.buffer.slice(base, base + n * 6));
  for (let i = 0; i < n * 3; i++) P[i] = D.lo[i % 3] + q[i] / 65535 * D.sz[i % 3];
  let o = base + n * 6;
  o += (4 - (n * 6) % 4) % 4;
  if (magic === 'IVWT') return { D, P, uv: new Uint16Array(u.buffer.slice(o, o + n * 4)) };
  const col = new Uint8Array(u.buffer.slice(o, o + n * 4));
  o += n * 4;
  const idx = new Uint32Array(u.buffer.slice(o, o + D.nf * 12));
  o += D.nf * 12;
  return { D, P, col, idx, nrm: D.normals ? new Int16Array(u.buffer.slice(o, o + n * 4)) : null };
}

let bin = new Uint16Array(0), src = new Uint32Array(0), depth = new Float32Array(0), spare = null;   // 重複使用，手機記憶體才不會一直長
const K = 65536, count = new Uint32Array(K + 1);

function sort({ d, e, pose, use, g, lift, reach }) {
  let cap = 0;
  sets.forEach((s, k) => { if (s && use[k]) cap += s.n; });
  if (bin.length < cap || bin.length > cap * 2) { bin = new Uint16Array(cap); src = new Uint32Array(cap); depth = new Float32Array(cap); spare = null; }
  let m = 0, lo = 1e9, hi = -1e9;
  sets.forEach((s, k) => {
    if (!s || !use[k]) return;
    let a = d[0], b = d[1], c = d[2], off = -(d[0] * e[0] + d[1] * e[1] + d[2] * e[2]);
    if (k && pose) {
      const cs = Math.cos(pose[3]), sn = Math.sin(pose[3]);
      off += a * pose[0] + b * pose[1] + c * pose[2];
      [a, b] = [a * cs + b * sn, -a * sn + b * cs];
    }
    const tag = k ? 0x80000000 : 0;
    for (const { P, base, lift: n } of s.parts) {
      if (n !== undefined && lift) {          // 可以升降的管線：先算出目前的高度（和 viewer.js 的 LF 相同）
        const [z0, z1, dz] = lift[n], k = 1 + dz / (z1 - z0);
        for (let i = base, j = 0; j < P.length; i++, j += 3) {
          const z = P[j + 2], v = P[j] * a + P[j + 1] * b + (z < z0 ? z - dz : z1 - (z1 - z) * k) * c + off;
          if (v < 0.05) continue;
          depth[m] = v; src[m++] = (i | tag) >>> 0;
          if (v < lo) lo = v;
          if (v > hi) hi = v;
        }
        continue;
      }
      const end = reach && !k ? reach : 1e9;       // 大場域：太遠的不畫
      for (let i = base, j = 0; j < P.length; i++, j += 3) {
        const v = P[j] * a + P[j + 1] * b + P[j + 2] * c + off;
        if (v < 0.05 || v > end) continue;       // 在鏡頭後面的不畫
        depth[m] = v; src[m++] = (i | tag) >>> 0;
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
    }
  });
  count.fill(0);
  // 用倒數深度分格：近的分得細，遠的分得粗
  const ih = 1 / hi, k = (K - 1) / Math.max(1 / lo - ih, 1e-9);
  for (let i = 0; i < m; i++) { const q = Math.min(K - 1, (1 / depth[i] - ih) * k) | 0; bin[i] = q; count[q + 1]++; }
  for (let i = 0; i < K; i++) count[i + 1] += count[i];
  const O = spare && spare.length >= m ? spare : new Uint32Array(cap);
  spare = null;
  for (let i = 0; i < m; i++) O[count[bin[i]]++] = src[i];
  postMessage({ type: 'sorted', O, m, g }, [O.buffer]);
}

onmessage = async ev => {
  const q = ev.data;
  if (q.cmd === 'sort') return sort(q);
  if (q.cmd === 'back') { spare = q.O; return; }          // 畫面用完的順序表還回來
  if (q.cmd === 'use') { sets[q.slot] = q.parts ? { parts: q.parts, n: q.parts.reduce((s, x) => s + x.P.length / 3, 0) } : null; return; }
  try {
    const u = q.data ? new Uint8Array(q.data) : await download(q.url, (p, w) => postMessage({ type: 'progress', id: q.id, p, w }));
    if (q.cmd === 'splat') {
      const r = splat(u);
      postMessage({ type: 'done', id: q.id, r }, [r.X.buffer, r.P.buffer]);
    } else {
      const r = mesh(u);
      postMessage({ type: 'done', id: q.id, r }, [r.P.buffer, (r.uv || r.col).buffer, ...(r.idx ? [r.idx.buffer] : []), ...(r.nrm ? [r.nrm.buffer] : [])]);
    }
  } catch (err) {
    postMessage({ type: 'error', id: q.id, message: String(err.message || err) });
  }
};
