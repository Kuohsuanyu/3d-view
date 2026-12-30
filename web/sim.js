// 模擬的雞和番茄：只算位置，不碰畫面。畫法在 viewer.js 的 crowd()
/* 模擬雞群：只算位置和姿勢，不碰畫面。座標＝資料庫的雞舍座標（公尺，z 向上）。
   const f = IvwFlock.create({ n: 80, area: [x0, y0, x1, y1], occupancy, seed });
   f.step(dt, [[x, y, 半徑], …]);     // 人和車的位置，可以不給
   f.data                             // Float32Array(n*6)：x, y, z, 朝向（弧度）, 大小, 姿勢 0 站 1 左腳 2 右腳 3 啄
   可以不給的選項：
     ground  ground.json 的內容，雞會踩在地面高度上；f.litter = true 時改踩墊料表面
     pans    ground.json 的 pans，雞會繞開飼料盤，也會走過去吃
   f.mix：Float32Array(n*2)，下一個姿勢、混合量 0～1。四個網格的頂點順序相同，
          用它在兩個姿勢之間內插，腳就完全不會滑；不用也可以，照 data 的姿勢直接畫。 */
(function (root) {
  'use strict';
  const STEP = .045, BODY = .125, SKIN = .27, PI2 = Math.PI * 2;      // 半步長（和網格一致）、離障礙、彼此中心距離
  const CYCLE = [1, 0, 2, 0];
  const wrap = a => a - PI2 * Math.round(a / PI2), clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  function rng(s) { s = (s >>> 0) || 1; return () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

  /** 離障礙多遠（公尺），10 公分格 → 5 公分格的距離表 */
  function field(area, occ, pans) {
    const c = .05, x0 = area[0], y0 = area[1], nx = Math.max(4, Math.ceil((area[2] - x0) / c)), ny = Math.max(4, Math.ceil((area[3] - y0) / c)), D = new Float32Array(nx * ny).fill(9);
    let bits = null; if (occ && occ.bits) { const s = root.atob(occ.bits); bits = Uint8Array.from(s, k => k.charCodeAt(0)); }
    const hit = (x, y) => { if (!bits) return false; const i = Math.floor((x - occ.origin[0]) / occ.cell), j = Math.floor((y - occ.origin[1]) / occ.cell); if (i < 0 || j < 0 || i >= occ.nx || j >= occ.ny) return true; const k = i * occ.ny + j; return (bits[k >> 3] >> (7 - (k & 7)) & 1) === 1; };
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (i === 0 || j === 0 || i === nx - 1 || j === ny - 1 || hit(x0 + (i + .5) * c, y0 + (j + .5) * c)) D[j * nx + i] = 0;
    const a = c, b = c * Math.SQRT2, rel = (k, m, w) => { if (D[m] + w < D[k]) D[k] = D[m] + w; };
    for (let j = 1; j < ny; j++) for (let i = 1; i < nx - 1; i++) { const k = j * nx + i; rel(k, k - 1, a); rel(k, k - nx, a); rel(k, k - nx - 1, b); rel(k, k - nx + 1, b); }
    for (let j = ny - 2; j >= 0; j--) for (let i = nx - 2; i > 0; i--) { const k = j * nx + i; rel(k, k + 1, a); rel(k, k + nx, a); rel(k, k + nx + 1, b); rel(k, k + nx - 1, b); }
    // 飼料盤另外存（盤子半徑約 17 公分），雞的胸口可以貼到盤邊
    const P = (pans || []).filter(p => p[0] > area[0] && p[0] < area[2] && p[1] > area[1] && p[1] < area[3]);
    const G = new Map(); P.forEach((p, i) => { const k = Math.floor(p[0]) * 1000 + Math.floor(p[1]); (G.get(k) || G.set(k, []).get(k)).push(i); });
    const at = (x, y) => { const u = (x - x0) / c - .5, v = (y - y0) / c - .5, i = clamp(Math.floor(u), 0, nx - 2), j = clamp(Math.floor(v), 0, ny - 2), s = clamp(u - i, 0, 1), t = clamp(v - j, 0, 1), k = j * nx + i; return (D[k] * (1 - s) + D[k + 1] * s) * (1 - t) + (D[k + nx] * (1 - s) + D[k + nx + 1] * s) * t; };
    const pan = (x, y) => { let m = 9, w = -1; for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) { const l = G.get((Math.floor(x) + i) * 1000 + Math.floor(y) + j); if (l) for (const q of l) { const d = Math.hypot(P[q][0] - x, P[q][1] - y); if (d < m) { m = d; w = q; } } } return [m, w]; };
    return { at, pan, P };
  }

  function create(o) {
    const n = o.n | 0, area = o.area, R = rng(o.seed == null ? Math.random() * 4294967296 : o.seed), F = field(area, o.occupancy, o.pans), PAN = .17 + .165;
    const data = new Float32Array(n * 6), mix = new Float32Array(n * 2), B = [], r = (a, b) => a + (b - a) * R();
    const free = (x, y) => F.at(x, y) > BODY && F.pan(x, y)[0] > PAN;
    let gap = SKIN, tries = 0;
    while (B.length < n) {                                     // 太擠就慢慢縮小間距，最少 22 公分
      const x = r(area[0], area[2]), y = r(area[1], area[3]); if (++tries % 4000 === 0) { gap = Math.max(.22, gap - .01); if (tries > 80000) break; }
      if (!free(x, y)) continue; let ok = true; for (const b of B) if (Math.hypot(b.x - x, b.y - y) < gap) { ok = false; break; } if (!ok) continue;
      const m = r(.90, 1.05); B.push({ x, y, h: r(0, PI2), size: m, st: 0, t: r(0, 4), s: r(0, 4), goal: null, v: 0, peck: 0, ph: r(0, PI2), pose: 0, next: 0, w: 0, turn: R() < .5 ? 1 : -1, busy: 0, stuck: 0 });
    }
    const cnt = B.length, GX = .5, gw = Math.ceil((area[2] - area[0]) / GX) + 3, gh = Math.ceil((area[3] - area[1]) / GX) + 3, head = new Int32Array(gw * gh), link = new Int32Array(cnt), cell = (x, y) => (Math.floor((y - area[1]) / GX) + 1) * gw + Math.floor((x - area[0]) / GX) + 1;
    const g = o.ground || null, ground = (x, y) => { if (!g) return 0; const Z = f.litter && g.litter || g.floor, u = clamp((x - g.origin[0]) / g.cell - .5, 0, g.nx - 1.001), v = clamp((y - g.origin[1]) / g.cell - .5, 0, g.ny - 1.001), i = u | 0, j = v | 0, s = u - i, t = v - j, k = j * g.nx + i; return ((Z[k] * (1 - s) + Z[k + 1] * s) * (1 - t) + (Z[k + g.nx] * (1 - s) + Z[k + g.nx + 1] * s) * t) / 1000; };

    function think(b) {                                        // 0 站、1 走、2 啄、3 讓開
      const q = R(); b.goal = null;
      if (b.st === 1 && b.eat >= 0) { b.st = 2; b.t = r(4, 12); b.peck = 0; return; }
      if (q < .34) { b.st = 1; b.t = r(1.6, 6); b.eat = -1; const near = F.P.length && R() < .35 ? F.pan(b.x, b.y) : null; if (near && near[1] >= 0 && near[0] < 1.4) { b.eat = near[1]; const p = F.P[near[1]], a = Math.atan2(b.y - p[1], b.x - p[0]) + r(-.6, .6); b.goal = [p[0] + Math.cos(a) * (PAN + .02), p[1] + Math.sin(a) * (PAN + .02)]; b.t = 9; } else { const a = b.h + (R() + R() - 1) * 1.7, d = r(.4, 1.8); b.goal = [b.x + Math.cos(a) * d, b.y + Math.sin(a) * d]; } }
      else if (q < .62) { b.st = 2; b.t = r(1.5, 5); b.peck = 0; b.eat = -1; }
      else { b.st = 0; b.t = r(1.5, 7); b.eat = -1; }
    }

    const near = (b, men) => { let m = null, d = 9; for (const q of men) { const e = Math.hypot(b.x - q[0], b.y - q[1]) - (q[2] || 0); if (e < d) { d = e; m = q; } } if (m && m[2]) { const l = Math.hypot(b.x - m[0], b.y - m[1]) || 1, k = Math.min(m[2], l - .01) / l; m = [m[0] + (b.x - m[0]) * k, m[1] + (b.y - m[1]) * k]; } return m; };
    function sub(dt, men) {
      head.fill(-1); for (let i = 0; i < cnt; i++) { const k = cell(B[i].x, B[i].y); link[i] = head[k]; head[k] = i; }
      for (let i = 0; i < cnt; i++) {
        const b = B[i], man = men && men.length ? near(b, men) : null; b.t -= dt; b.ph += dt; let want = 0, dir = b.h, ax = 0, ay = 0;
        const mx = man ? b.x - man[0] : 9, my = man ? b.y - man[1] : 9, md = Math.hypot(mx, my), shy = md < 1.05;
        if (shy) { b.st = 3; b.t = r(.3, .8); b.eat = -1; } else if (b.t <= 0) think(b);
        if (b.st === 1 && b.goal) { const gx = b.goal[0] - b.x, gy = b.goal[1] - b.y, d = Math.hypot(gx, gy); if (d < .06) { b.t = 0; } else { ax = gx / d; ay = gy / d; want = .20 * Math.min(1, d / .1 + .3); } }
        if (b.st === 3) { const d = md || 1; if (shy && (b.look = (b.look || 0) - dt) <= 0) { b.look = .25; b.esc = escape(i, b, man); } const go = shy ? b.esc : b.h; ax = Math.cos(go); ay = Math.sin(go); want = shy ? .35 + .55 * (1.05 - Math.min(md, 1.05)) : .25; }
        // 避開牆、柱子、飼料盤、別隻雞
        if (want > 0) {
          const e = .06, d = F.at(b.x, b.y), w = clamp((BODY + .16 - d) / .16, 0, 1); if (w > 0) { let nx = F.at(b.x + e, b.y) - F.at(b.x - e, b.y), ny = F.at(b.x, b.y + e) - F.at(b.x, b.y - e); const l = Math.hypot(nx, ny) || 1; nx /= l; ny /= l; const into = ax * nx + ay * ny; if (into < 0) { ax -= nx * into * w; ay -= ny * into * w; ax += -ny * b.turn * w * .7 + nx * .35 * w; ay += nx * b.turn * w * .7 + ny * .35 * w; } }
          const p = F.pan(b.x, b.y); if (p[1] >= 0 && p[1] !== b.eat && p[0] < PAN + .15) { const q = F.P[p[1]], w2 = (PAN + .15 - p[0]) / .15, nx = (b.x - q[0]) / p[0], ny = (b.y - q[1]) / p[0], into = ax * nx + ay * ny; if (into < 0) { ax += (-nx * into - ny * b.turn * .8) * w2; ay += (-ny * into + nx * b.turn * .8) * w2; } }
        }
        let px = 0, py = 0; const c0 = cell(b.x, b.y);
        for (let u = -1; u < 2; u++) for (let v = -1; v < 2; v++) for (let j = head[c0 + u * gw + v]; j >= 0; j = link[j]) if (j !== i) { const q = B[j], dx = b.x - q.x, dy = b.y - q.y, d = Math.hypot(dx, dy) || .001; if (d < .42) { const w = (.42 - d) / .15; px += dx / d * w; py += dy / d * w; } }
        const pl = Math.hypot(px, py); if (pl > 1.05 && b.st !== 3 && b.st !== 1) { b.st = 1; b.eat = -1; b.t = r(.6, 1.4); b.goal = [b.x + px / pl * .5, b.y + py / pl * .5]; }
        if (want > 0) { ax += px * .55; ay += py * .55; const l = Math.hypot(ax, ay); if (l > .05) dir = Math.atan2(ay, ax); }
        // 轉身：腳要跟著踏，不能原地滑
        let dh = wrap(dir - b.h); if (b.st === 2 && b.eat >= 0) { const q = F.P[b.eat]; dh = wrap(Math.atan2(q[1] - b.y, q[0] - b.x) - b.h); if (Math.abs(dh) < .12) dh = 0; }
        const rate = b.st === 3 ? 7 : 3.2, tr = clamp(dh * 5, -rate, rate) * dt; let sp = want * clamp(1.25 - Math.abs(dh) * .9, 0, 1);
        b.v += (sp - b.v) * (1 - Math.exp(-dt * 9)); if (want === 0 && b.v < .015) b.v = 0;
        const f1 = b.s - Math.floor(b.s), pulse = b.v > .4 ? 1 : 1 - .55 * Math.cos(PI2 * f1); let go = b.v * pulse * dt;       // 一步一頓，在換腳時走得快
        let nx = b.x + Math.cos(b.h) * go, ny = b.y + Math.sin(b.h) * go, bad = go > 0 && !ok(i, b, nx, ny);
        if (bad) { go = 0; nx = b.x; ny = b.y; b.v = 0; b.stuck += dt; if (b.stuck > .35) { b.stuck = 0; b.turn = -b.turn; const a = b.h + b.turn * r(1.2, 2.6); if (b.st === 1 && b.eat >= 0 && F.pan(b.x, b.y)[0] < PAN + .16) b.t = 0; else { b.st = b.st === 3 && shy ? 3 : 1; b.eat = -1; b.goal = [b.x + Math.cos(a) * .7, b.y + Math.sin(a) * .7]; b.t = r(.8, 2); } } } else b.stuck = Math.max(0, b.stuck - dt);
        b.x = nx; b.y = ny; b.h = wrap(b.h + tr); const ds = go + Math.abs(tr) * .05; b.s += ds / (STEP * b.size);
        // 姿勢
        if (b.st === 2 && ds < 1e-5) { b.peck += dt; const T = .95, k = b.peck % T / T, on = Math.sin(Math.floor(b.peck / T) * 12.9 + b.ph0) > -.35; const w = on ? k < .14 ? k / .14 : k < .30 ? 1 : k < .46 ? 1 - (k - .30) / .16 : 0 : 0; b.pose = 0; b.next = 3; b.w = w; }
        else if (ds < 1e-5 && b.v === 0) { const k = b.s % 2, o1 = Math.abs(k - 1) < 1 ? 1 - Math.abs(k - 1) : 0; if (o1 < .999) { const s1 = Math.floor(b.s / 2) * 2 + 1; b.s += clamp(s1 - b.s, -dt * 3.5, dt * 3.5); } walk(b); }      // 停下來時把腳收回站姿
        else walk(b);
        // 擠在一起時輕輕推開，和走路一樣算腳步
        if (pl > 0) push(i, b, dt);
      }
    }
    /** 往哪裡讓：試 16 個方向，走得通、離人最遠的 */
    function escape(i, b, man) {
      let best = -9, a0 = Math.atan2(b.y - man[1], b.x - man[0]); for (let k = 0; k < 16; k++) { const a = a0 + (k + 1 >> 1) * (k & 1 ? 1 : -1) * PI2 / 16, c = Math.cos(a), s = Math.sin(a); let m = 9, run = 0; for (const l of [.08, .2, .35, .5]) { const x = b.x + c * l, y = b.y + s * l; if (F.at(x, y) < BODY || F.pan(x, y)[0] < PAN) break; run = l; m = Math.min(m, Math.hypot(x - man[0], y - man[1])); } if (!run) continue; const v = Math.hypot(b.x + c * run - man[0], b.y + s * run - man[1]) + .8 * Math.min(m, .5) + .4 * run; if (v > best) { best = v; a0 = a0; b.pick = a; } }
      return best > -9 ? b.pick : a0;
    }
    function walk(b) { const k = Math.floor(b.s), w = b.s - k; b.pose = CYCLE[k & 3]; b.next = CYCLE[k + 1 & 3]; b.w = w; }
    function ok(i, b, x, y) {
      const d = F.at(x, y); if (d < BODY && d < F.at(b.x, b.y)) return false; const p = F.pan(x, y); if (p[0] < PAN && p[0] < F.pan(b.x, b.y)[0]) return false;
      const c0 = cell(x, y); for (let u = -1; u < 2; u++) for (let v = -1; v < 2; v++) for (let j = head[c0 + u * gw + v]; j >= 0; j = link[j]) if (j !== i) { const q = B[j], e = Math.hypot(q.x - x, q.y - y); if (e < SKIN && e < Math.hypot(q.x - b.x, q.y - b.y)) return false; } return true;
    }
    function push(i, b, dt) {
      const c0 = cell(b.x, b.y); for (let u = -1; u < 2; u++) for (let v = -1; v < 2; v++) for (let j = head[c0 + u * gw + v]; j >= 0; j = link[j]) if (j !== i) { const q = B[j], dx = b.x - q.x, dy = b.y - q.y, d = Math.hypot(dx, dy) || .001; if (d < SKIN - .004) { const m = Math.min(SKIN - d, .12 * dt), x = b.x + dx / d * m, y = b.y + dy / d * m; if (F.at(x, y) >= BODY && F.pan(x, y)[0] >= PAN) { b.x = x; b.y = y; b.s += m / (STEP * b.size); } } }
    }
    function out() { for (let i = 0; i < cnt; i++) { const b = B[i], k = i * 6; data[k] = b.x; data[k + 1] = b.y; data[k + 2] = ground(b.x, b.y); data[k + 3] = b.h; data[k + 4] = b.size; data[k + 5] = b.w < .5 ? b.pose : b.next; mix[i * 2] = b.next; mix[i * 2 + 1] = b.w; base[i] = b.pose; } }
    const base = new Uint8Array(n), f = { n: cnt, data, mix, base, litter: false, step(dt, man) { dt = clamp(+dt || 0, 0, .25); const m = Math.max(1, Math.ceil(dt / .034)); for (let i = 0; i < m; i++) sub(dt / m, man); out(); } };
    B.forEach(b => { b.eat = -1; b.ph0 = b.ph; b.s = Math.floor(b.s / 2) * 2 + 1; }); out(); return f;
  }
  root.IvwFlock = { create };
})(typeof window !== 'undefined' ? window : globalThis);

/* 模擬番茄：隨機挑「葉子旁邊」的位置長出一串一串的果。只算位置。
   IvwTomato.create({ rows, seed, amount }) → { data, trusses }；data 每顆 6 個數字：x, y, z, 朝向, 大小, 種類（0 紅 1 轉色 2 青 3 果梗） */
(function (root) {
  'use strict';
  const A = [-.03, 0, 0], B = [.055, 0, .02], C = [.055, 0, -.15], arc = t => [0, 1, 2].map(k => (1 - t) * (1 - t) * A[k] + 2 * t * (1 - t) * B[k] + t * t * C[k]);
  function create(o) {
    let s = (o.seed == null ? Math.random() * 4294967296 : o.seed) >>> 0 || 1;
    const R = () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }, r = (a, b) => a + (b - a) * R();
    const Q = o.rows.anchors, all = [], used = [], out = [];
    for (let i = 0; i < Q.length; i += 4) all.push([Q[i] / 1000, Q[i + 1] / 1000, Q[i + 2] / 1000, Q[i + 3]]);
    for (let i = all.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [all[i], all[j]] = [all[j], all[i]]; }
    const want = Math.round(all.length * .5 * (o.amount == null ? .5 : o.amount));
    for (const a of all) {
      if (used.length >= want) break;
      if (used.some(u => u[3] === a[3] && Math.abs(u[1] - a[1]) < .5 && Math.abs(u[0] - a[0]) < .15 && Math.abs(u[2] - a[2]) < .22)) continue;
      used.push(a);
      const yaw = a[3] * Math.PI / 2 + r(-.7, .7), size = r(.9, 1.1), c = Math.cos(yaw), q = Math.sin(yaw), n = 5 + Math.floor(R() * 4), ripe = .95 - (a[2] - .7) * .75 + r(-.28, .28);
      const put = (p, turn, k, kind) => out.push(a[0] + (c * p[0] - q * p[1]) * size, a[1] + (q * p[0] + c * p[1]) * size, a[2] + p[2] * size, turn, k, kind);
      put([0, 0, 0], yaw, size, 3);
      for (let k = 0; k < n; k++) {                    // 靠近莖的先熟
        const p = arc(.30 + .70 * k / 7), side = k % 2 ? 1 : -1, D = r(.027, .033), m = ripe + (.5 - k / n) * .5 + r(-.06, .06);
        put([p[0] + .005 + r(-.002, .002), p[1] + side * .0165, p[2] - .007 - D * .80], r(0, 6.28), D * size, m > .66 ? 0 : m > .50 ? 1 : 2);
      }
    }
    return { data: Float32Array.from(out), trusses: used.length };
  }
  root.IvwTomato = { create };
})(typeof window !== 'undefined' ? window : globalThis);
