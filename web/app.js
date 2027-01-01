/* 首頁與資產頁。資料來自 catalog.json 和每個資產的 asset.json。 */
'use strict';
(() => {
  const app = document.getElementById('app');
  const TYPES = { field: ['場域', 'Fields', 'fields'], vehicle: ['車輛', 'Vehicles', 'vehicles'] };
  const SWATCH = ['#c8102e', '#f2b807', '#e8641b', '#1f6f3a', '#1557a8', '#e9e6da', '#8a9199', '#24282c'];
  const vault = window.IvwVault || null;      // 有密碼的展示網頁才有，負責解密
  // 更新前就開著（或瀏覽器留著）的舊密碼頁，會拿舊的解密程式配這份新程式，以前會停在「檢查密碼中…」。版本對不上就換成新版，密碼已經記住，不用再輸入
  const BUILD = '?v=dcafcd4d';                           // 產生展示網頁時換成版本
  if (vault && (!vault.sites || BUILD && !(document.querySelector('script[src*="app.js"]') || { src: '' }).src.endsWith(BUILD))) {
    let first = false;
    try { first = !sessionStorage.getItem('ivw-swap' + BUILD); sessionStorage.setItem('ivw-swap' + BUILD, '1'); } catch (e) { /* 不能存就不自動重來，免得一直重新整理 */ }
    if (first || !vault.sites) {
      const p = document.createElement('p');
      p.className = 'wait'; p.textContent = first ? '網頁有更新，換成新版中…' : '網頁有更新，請重新整理。';
      app.replaceChildren(p);
      if (first) setTimeout(() => location.reload(), 400);
      window.IvwReady = true;
      return;
    }
  }
  // 展示網頁分成好幾個網站（場域、車輛、遊戲…），程式是同一份，差在 <html data-site> 寫的是哪一個
  const SITES = vault ? vault.sites : [], here = document.documentElement.dataset.site || '', site = SITES.find(s => s.repo === here) || null, ONLY = site && TYPES[site.kind] ? site.kind : '';
  const siteUrl = s => new URL('../' + s.repo + '/', location.href).href;
  let catalog = null, viewer = null, route = 0, settle = null;      // settle：離開目前頁面前要做的事

  /** 建立元素；文字一律當純文字處理 */
  function h(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? '' : v);
    }
    kids.flat().forEach(k => k !== null && k !== undefined && k !== false && e.append(k));
    return e;
  }
  const press = (b, v) => b.setAttribute('aria-pressed', String(!!v));
  const size = n => n >= 1e6 ? (n / 1e6).toFixed(n < 1e7 ? 1 : 0) + ' MB' : Math.max(1, Math.round(n / 1e3)) + ' KB';
  const cm = m => m < 3 ? Math.round(m * 100) + ' 公分' : (+m.toFixed(2)) + ' 公尺';
  const dimText = d => [d.length, d.width, d.height].every(v => v < 3)
    ? [d.length, d.width, d.height].map(v => Math.round(v * 100)).join(' × ') + ' 公分'
    : [d.length, d.width, d.height].map(v => +v.toFixed(2)).join(' × ') + ' 公尺';
  const fetchJson = async u => { if (vault) return vault.json(u); const r = await fetch(u, { cache: 'no-cache' }); if (!r.ok) throw new Error('讀不到 ' + u + '（' + r.status + '）'); return r.json(); };
  const known = new Map();                      // 讀過的說明檔留著，同一次瀏覽不用再抓
  const json = u => { if (!known.has(u)) { const p = fetchJson(u); known.set(u, p); p.catch(() => known.delete(u)); } return known.get(u); };

  // ---------- 預先載入：在首頁就先下載，點進去時大多已經好了。只放在記憶體，進了別的項目或離開網頁就清掉 ----------
  const net = navigator.connection || {}, thrifty = !!net.saveData || /2g/.test(net.effectiveType || '');      // 手機自己開了省流量，或網路慢到不行，才只用標準版
  const handy = matchMedia('(pointer: coarse)').matches;
  const ahead = (() => {
    const LIMIT = (thrifty ? 60 : handy ? 130 : (navigator.deviceMemory || 8) < 8 ? 120 : 280) * 1e6, box = new Map(), key = u => new URL(u, location.href).href;
    let todo = [], busy = 0;
    const next = () => {
      while (busy < 2 && todo.length) {
        const x = { ...todo.shift(), p: 0, stop: new AbortController(), on: null }, k = key(x.url);
        if (box.has(k) || [...box.values()].reduce((a, y) => a + y.bytes, x.bytes) > LIMIT) continue;
        busy++;
        box.set(k, x);
        x.job = vault ? vault.data(x.url, (p, w) => { x.p = p; if (w) x.bytes = w; if (x.on) x.on(p, x.bytes); }, x.stop.signal) : fetch(x.url, { signal: x.stop.signal, priority: 'low' }).then(r => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); });
        x.job.then(() => { x.done = true; }, () => { if (box.get(k) === x) box.delete(k); }).then(() => { busy--; next(); });
      }
    };
    return {
      /** 排隊下載。L：[{ url, bytes, of 屬於哪個項目 }]，soon＝排到最前面 */
      add(L, soon) { L = L.filter(x => !box.has(key(x.url))); const k = new Set(L.map(x => x.url)); todo = todo.filter(x => !k.has(x.url)); todo = soon ? L.concat(todo) : todo.concat(L); next(); },
      first(of) { todo = todo.filter(x => x.of === of).concat(todo.filter(x => x.of !== of)); },
      /** 拿走一個檔（還在下載就接著等）；沒有就回傳 null */
      take(url, on) { const k = key(url), x = box.get(k); if (!x) return null; box.delete(k); x.on = on; if (on) on(x.p, x.bytes); return x.job; },
      /** 下載到幾成，0～1；沒有在下載就是 0 */
      part: url => { const x = box.get(key(url)); return !x ? 0 : x.done ? 1 : x.p * .99; },
      /** 只留這些項目的，其他停止下載並清掉 */
      only(...of) { todo = todo.filter(x => of.includes(x.of)); for (const [k, x] of box) if (!of.includes(x.of)) { box.delete(k); if (!x.done) x.stop.abort(); } }
    };
  })();
  addEventListener('pagehide', () => ahead.only());
  const bestOf = V => V.versions.find(x => x.id === V.default) || V.versions[0];
  const safeOf = V => { const b = bestOf(V); return V.versions.find(x => x.mb < b.mb && x.layers[0].type === b.layers[0].type) || null; };      // 同一種外觀、比較小的版本
  const need = (A, path, L) => L.map(l => ({ url: path + '/' + l.file, of: path, bytes: (A.files.find(f => f.path === l.file) || {}).bytes || 0 }));

  /** 首頁：先載場域的高清版，再載車輛和遊戲選單，最後才是備用的標準版 */
  async function preload(my) {
    if (net.saveData) return;
    await new Promise(ok => setTimeout(ok, 400));        // 讓縮圖先出來
    const all = (await Promise.all(catalog.assets.filter(a => !ONLY || a.type === ONLY).map(a => json(a.path + '/asset.json').then(A => ({ A, path: a.path }), () => null)))).filter(Boolean).sort((a, b) => (a.A.type === 'vehicle') - (b.A.type === 'vehicle'));
    if (my !== route) return;
    const best = f => all.filter(f).flatMap(({ A, path }) => need(A, path, bestOf(A.preview).layers));
    const safe = all.flatMap(({ A, path }) => { const x = safeOf(A.preview); return x ? need(A, path, x.layers) : []; });
    if (thrifty) ahead.add(safe);
    else ahead.add(best(x => x.A.type !== 'vehicle').concat(best(x => x.A.type === 'vehicle')));
    if (vault && !ONLY) ahead.add([{ url: 'farm/dist/launcher.js', of: 'play', bytes: 1e6 }, { url: 'farm/shared/style.css', of: 'play', bytes: 1e5 }]);
    if (!handy) ahead.add(safe);
  }

  /** 圖片或影片封面：一般網頁直接給路徑，有密碼的網頁解密後再給 */
  function picture(e, attr, path) { if (vault) vault.picture(path).then(u => e.setAttribute(attr, u), err => console.error(err)); else e.setAttribute(attr, path); return e; }

  // 記住正在開高清版。手機記憶體不夠時整頁會被關掉，這個記號會留著，下次就只用標準版
  const risk = {
    get: k => { try { return localStorage.getItem('ivw-try2-' + k); } catch (e) { return null; } },
    set: (k, v) => { try { if (v) localStorage.setItem('ivw-try2-' + k, v); else localStorage.removeItem('ivw-try2-' + k); } catch (e) { /* 不能存就算了 */ } }
  };

  function stopPage(title, ...lines) { app.replaceChildren(h('div', { class: 'stop' }, h('h1', {}, title), lines.map(t => h('p', {}, t)))); }

  // ---------- 首頁 ----------
  function home() {
    document.title = site ? site.title : '3D 展示';
    let type = ONLY || 'all', word = '';
    const list = h('div');
    const card = a => h('a', { class: 'card', href: '#/' + a.path, onpointerenter: () => ahead.first(a.path), onpointerdown: () => ahead.first(a.path) }, picture(h('img', { alt: a.name.zh + '縮圖', loading: 'lazy', width: 960, height: 600 }), 'src', a.path + '/' + a.thumb),
      h('div', {}, h('h3', {}, a.name.zh), h('p', { class: 'en' }, a.name.en),
        h('dl', {}, h('dt', {}, '長 × 寬 × 高'), h('dd', {}, dimText(a.dimensions_m)), h('dt', {}, '掃描日期'), h('dd', {}, a.scan_date))));
    const draw = () => {
      const hit = catalog.assets.filter(a => (type === 'all' || a.type === type) && (!word || (a.name.zh + a.name.en + a.id).toLowerCase().includes(word)));
      list.replaceChildren(...Object.keys(TYPES).map(t => {
        const s = hit.filter(a => a.type === t);
        return s.length ? h('section', {}, h('h2', {}, TYPES[t][0], h('small', {}, TYPES[t][1] + '，' + s.length + ' 個')), h('div', { class: 'cards' }, s.map(card))) : '';
      }));
      if (!hit.length) list.replaceChildren(h('p', { class: 'wait' }, '沒有符合的項目。'));
    };
    const tabs = SITES.length ? [] : [['all', '全部'], ['field', '場域'], ['vehicle', '車輛']].map(([k, t]) => h('button', { class: 'btn', type: 'button', 'aria-pressed': String(k === 'all'), onclick: e => { type = k; tabs.forEach(b => press(b, b === e.currentTarget)); draw(); } }, t));
    app.replaceChildren(h('div', { class: 'home' }, h('div', { class: 'filter' }, tabs, h('input', { type: 'search', placeholder: '搜尋名稱', 'aria-label': '搜尋名稱', oninput: e => { word = e.target.value.trim().toLowerCase(); draw(); } })), list));
    draw();
    const bar = app.querySelector('.filter');
    if (!SITES.length) bar.insertBefore(h('a', { class: 'btn', href: '#/fleet' }, '車隊架構'), bar.lastChild);
    bar.insertBefore(h('button', { class: 'btn intro', type: 'button', onclick: films }, '看介紹'), bar.lastChild);
    farmInfo().then(F => { if (F && bar.isConnected) bar.insertBefore(h('a', { class: 'btn main', href: '#/play' }, '玩遊戲'), bar.lastChild); });
  }

  /** 最上面的連結：每個網站都有同一排，互相連來連去 */
  function links() {
    const top = document.querySelector('.top');
    if (!top || !SITES.length || top.querySelector('nav')) return;
    const main = SITES.find(s => s.kind === 'home');
    top.append(h('nav', { class: 'sites', 'aria-label': '網站' }, SITES.filter(s => s.name).map(s => h('a', { href: siteUrl(s) + (s.repo === here ? '#/' : ''), 'data-at': s.repo }, s.name)), main ? h('a', { href: (main.repo === here ? '' : siteUrl(main)) + '#/fleet', 'data-at': 'fleet' }, '車隊') : null));
  }
  /** 標出現在在哪一頁 */
  function mark(p) { const at = /^fleet/.test(p) ? 'fleet' : here; document.querySelectorAll('.sites a').forEach(a => { if (a.dataset.at === at) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); }); }

  // ---------- 車隊架構：要看才載入 ----------
  async function fleet(my, id) {
    if (!window.IvwFleet) { const u = new URL('fleet.js' + BUILD, document.querySelector('script[src*="app.js"]').src).href; await new Promise((ok, no) => { const s = h('script', { src: u }); s.onload = ok; s.onerror = () => no(new Error('網頁沒有載入完整，請重新整理')); document.body.append(s); }); }
    const text = async u => { if (vault) return new TextDecoder().decode(await vault.data(u)); const r = await fetch(u, { cache: 'no-cache' }); if (!r.ok) throw new Error('讀不到 ' + u); return r.text(); };
    if (my === route) await window.IvwFleet.open(app, { h, json, text, picture, gone: () => my !== route }, id);
  }

  // ---------- 介紹影片：按了才下載，看過的留在記憶體，同一次瀏覽不用再抓 ----------
  const FILMS = [['3D 展示', 'media/intro', '69 秒', '3D展示導覽.mp4'], ['遊戲預告', 'farm/assets/trailer', '47 秒', '遊戲預告.mp4']], reels = new Map();
  /** 存到手機或電腦。iPhone 直接下載只會進「檔案」，用分享選單才能「儲存影片」到相簿 */
  async function keepFilm(url, name) {
    if (/iP(hone|ad|od)/.test(navigator.userAgent) || navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) {
      try {
        const f = new File([await (await fetch(url)).blob()], name, { type: 'video/mp4' });
        if (navigator.canShare && navigator.canShare({ files: [f] })) { await navigator.share({ files: [f] }); return; }
      } catch (e) { if (e.name === 'AbortError') return; }
    }
    const a = h('a', { href: url, download: name });
    document.body.append(a); a.click(); a.remove();
  }
  async function films() {
    const F = await farmInfo(), L = F ? FILMS : FILMS.slice(0, 1), old = document.activeElement;
    const v = h('video', { controls: true, playsinline: true }), say = h('p', { role: 'status' }), bar = h('b'), wait = h('div', { class: 'msg' }, say, h('i', {}, bar)), keep = h('button', { class: 'btn r', type: 'button', disabled: true }, '下載影片'), box = h('dialog', { class: 'film', 'aria-label': '介紹影片' });
    const show = async i => {
      const [name, p] = L[i], mine = box.now = {};
      tabs.forEach((b, k) => press(b, k === i));
      v.pause(); v.removeAttribute('src'); v.load(); v.controls = false; v.setAttribute('aria-label', name);
      picture(v, 'poster', p + '.jpg');
      say.textContent = '載入中…'; bar.style.width = 0; wait.hidden = false; keep.disabled = true;
      try {
        if (vault && !reels.has(p)) { const job = vault.url(p + '.mp4', q => { job.p = q; if (job.on) job.on(q); }); reels.set(p, job); job.catch(() => reels.delete(p)); }
        const job = reels.get(p), on = q => { if (box.now === mine) { say.textContent = '載入中 ' + Math.round(q * 100) + '%'; bar.style.width = q * 100 + '%'; } };
        if (job) { job.on = on; if (job.p) on(job.p); }
        const u = vault ? await job : p + '.mp4';
        if (box.now !== mine) return;
        v.src = u; v.controls = true; wait.hidden = true;
        keep.disabled = false; keep.onclick = () => keepFilm(u, L[i][3]);
        v.play().catch(() => { /* 瀏覽器不給自動播，按播放鍵就好 */ });
      } catch (e) { console.error(e); if (box.now === mine) say.textContent = '載入失敗，請再按一次上面的影片名稱。'; }
    };
    const tabs = L.map(([name, , len], i) => h('button', { class: 'btn', type: 'button', onclick: () => show(i) }, name, h('small', {}, len)));
    box.append(h('header', {}, tabs, keep, h('button', { class: 'btn', type: 'button', onclick: () => box.close() }, '關閉')), h('div', { class: 'reel' }, v, wait));
    box.addEventListener('click', e => { if (e.target === box) box.close(); });
    box.addEventListener('close', () => { box.now = null; v.pause(); box.remove(); if (old && old.isConnected) old.focus(); });
    document.body.append(box);
    box.showModal();
    show(0);
  }

  // ---------- 玩遊戲：全部的遊戲在另一個私人庫，加密後一起放在有密碼的網頁裡 ----------
  let farm = null;
  const farmInfo = () => farm || (farm = vault ? vault.json('farm/data/fields.json').catch(() => null) : Promise.resolve(null));
  async function playFarm(my, first) {
    const only = site && site.game || '', to2 = kind => { location.href = siteUrl(SITES.find(s => s.kind === kind)); };      // only：這個網站只有一個遊戲
    const F = await farmInfo();
    if (my !== route) return;
    if (!F) return stopPage('這裡沒有放遊戲', '請回主畫面。');
    const [css, js] = await Promise.all(['farm/shared/style.css', 'farm/dist/launcher.js'].map(p => { const x = ahead.take(p); return x ? x.catch(() => vault.data(p)) : vault.data(p); }));
    if (my !== route) return;
    const link = document.querySelector('link[rel=stylesheet]'), style = h('style', {}, new TextDecoder().decode(css)), root = h('div', { id: 'farm-root' });
    link.disabled = true;                          // 兩邊的樣式同名，只留遊戲的
    document.head.append(style);
    document.body.replaceChildren(root);
    document.title = only ? site.title : '玩遊戲';
    document.querySelector('meta[name=viewport]').content = 'width=device-width,initial-scale=1,viewport-fit=cover';
    const u = URL.createObjectURL(new Blob([js], { type: 'text/javascript' }));
    await new Promise((ok, no) => { const s = h('script', { src: u }); s.onload = ok; s.onerror = () => no(new Error('遊戲沒有載入完整')); document.head.append(s); });
    URL.revokeObjectURL(u);
    const to = p => { location.hash = p; location.reload(); };
    addEventListener('hashchange', () => location.reload());          // 按瀏覽器的上一頁也回得去
    window.FarmGames.start(root, {
      data: vault.data, first: first || '', only, mine: first === 'race',                    // 從車輛頁進去就開自己配色的車
      exit: () => site && site.kind === 'play' ? to2('home') : to('#/'), menu: () => to('#/play'), more: only ? () => to2('play') : null,
      map: p => { const m = /^data\/fields\/([^/]+)\/(.+)$/.exec(p), f = m && F.fields.find(x => x.id === m[1] && x.library); return f ? f.library + '/' + m[2] : 'farm/' + p; }    // 掃描的場域和資料庫共用
    });
  }

  // ---------- 碰撞檢查：把車的底面和障礙框做分離軸測試 ----------
  function corners(b, p) {
    const c = Math.cos(p[3]), s = Math.sin(p[3]);
    return [[b[0], b[1]], [b[3], b[1]], [b[3], b[4]], [b[0], b[4]]].map(([x, y]) => [p[0] + c * x - s * y, p[1] + s * x + c * y]);
  }
  function overlap(Q, r) {
    const R = [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]];
    const axes = [[1, 0], [0, 1], [Q[1][0] - Q[0][0], Q[1][1] - Q[0][1]], [Q[3][0] - Q[0][0], Q[3][1] - Q[0][1]]];
    return axes.every(a => {
      const f = P => { const v = P.map(p => p[0] * a[0] + p[1] * a[1]); return [Math.min(...v), Math.max(...v)]; }, [a0, a1] = f(Q), [b0, b1] = f(R);
      return a1 > b0 && b1 > a0;
    });
  }

  /** 掃描當天的障礙格：車底框裡有沒有被占用的格子 */
  function blocked(m, b, p) {
    if (!m.map) m.map = Uint8Array.from(atob(m.bits), c => c.charCodeAt(0));
    const c = Math.cos(p[3]), s = Math.sin(p[3]), Q = corners(b, p), cell = v => Math.floor(v / m.cell);
    const X = Q.map(q => q[0] - m.origin[0]), Y = Q.map(q => q[1] - m.origin[1]);
    for (let i = Math.max(0, cell(Math.min(...X))); i <= Math.min(m.nx - 1, cell(Math.max(...X))); i++) {
      for (let j = Math.max(0, cell(Math.min(...Y))); j <= Math.min(m.ny - 1, cell(Math.max(...Y))); j++) {
        const k = i * m.ny + j;
        if (!(m.map[k >> 3] >> (7 - (k & 7)) & 1)) continue;
        const dx = m.origin[0] + (i + .5) * m.cell - p[0], dy = m.origin[1] + (j + .5) * m.cell - p[1], x = c * dx + s * dy, y = -s * dx + c * dy;
        if (x > b[0] && x < b[3] && y > b[1] && y < b[4]) return true;
      }
    }
    return false;
  }

  // ---------- 資產頁 ----------
  async function asset(entry, my) {
    const dir = entry.path + '/', A = await json(dir + 'asset.json');
    if (my !== route) return;
    document.title = A.name.zh + '｜3D 展示';
    const V = A.preview, layersOf = (a, ver) => ver.layers.map(l => ({ type: l.type, file: a.dir + l.file, lift: l.lift }));
    const phone = matchMedia('(pointer: coarse)').matches, O = V.outdoor || null;      // outdoor：另外載入的外部環境
    let out = false, picked = '';
    const sharp = ver => O && ver.id === V.default && !phone ? O.hd : O && O.lite;
    const M = V.sim || null;      // sim：疊在實拍上的模擬東西（墊料、雞、番茄）
    const shown = ver => layersOf(A, { layers: (out && !ver.outside ? ver.layers.filter(l => l.file !== O.replace).concat(sharp(ver)) : ver.layers) });
    A.dir = dir;
    const bar = h('b'), text = h('span', { role: 'status' }), msg = h('div', { class: 'msg' }, text, h('i', {}, bar));
    const say = (t, p) => { msg.hidden = !t; text.textContent = t || ''; bar.parentNode.hidden = p === undefined; bar.style.width = (p || 0) * 100 + '%'; };
    const note = h('p', { class: 'hint note', role: 'status', hidden: true });
    let noteOff = 0;
    const tell = (t, ms) => { clearTimeout(noteOff); note.hidden = !t; note.textContent = t || ''; if (ms) noteOff = setTimeout(() => { note.hidden = true; }, ms); };
    let quiet = '';                              // 正在背景換成哪個版本
    const progress = p => {
      const n = p < .99 ? ' ' + Math.round(p * 100) + '%' : '，整理中…';
      if (msg.hidden || !text.dataset.t) tell((quiet || '') + '載入中' + n, 4000); else say(text.dataset.t + n, p);      // 背景載入只用小提示，幾秒後自己收掉
    };
    const up = h('div', { class: 'tools up' }), down = h('div', { class: 'tools down' }), stage = h('div', { class: 'stage' }, up, down, msg);
    const side = h('aside', { class: 'side' });
    app.replaceChildren(h('div', { class: 'asset' }, stage, side));
    document.body.classList.add('in-asset');       // 小螢幕把最上面的標題列讓給畫面
    window.scrollTo(0, 0);

    let v;
    try {
      v = viewer = new Viewer(stage, { onProgress: progress, ahead: ahead.take, onError: m => say(m), onLost: () => lost(), onSpin: s => spin && press(spin, s), onCar: () => check(), onFollow: s => chase(s), onKeys: k => lit(k) });
      stage.append(up, down, msg, note);
    } catch (e) { console.error(e); say(e.message); }

    // 上方：版本、換色、全螢幕
    let current = null, spin = null, chase = () => {}, lit = () => {}, panel = () => {}, parked = () => {};
    // 一律直接開資產指定的預設版本（場域是高清）；標準版只在省流量或裝置跑不動時用
    const best = bestOf(V);
    const safe = safeOf(V), first = safe || best;
    let failed = !!safe && risk.get(A.id) === best.id, turn = 0, trying = false, weak = failed;       // weak：這台裝置只用標準版，放進來的車也一樣
    const mark = on => { trying = on; if (safe) risk.set(A.id, on || failed ? best.id : ''); };
    settle = () => mark(false);                  // 還沒開完就換頁不是當掉，下次照樣開高清
    const lost = () => {                         // 顯示晶片放不下高清版：記下來，重開就用標準版
      if (!safe || failed || !(trying || current === best)) return false;
      failed = true;
      mark(false);
      location.reload();
      return true;
    };
    const leave = () => { if (my !== route || document.hidden) mark(false); if (my !== route) document.removeEventListener('visibilitychange', leave); };
    document.addEventListener('visibilitychange', leave);                            // 切到別的程式不算當掉
    addEventListener('pagehide', () => mark(false), { once: true });                 // 正常離開也不算
    const pick = h('select', { 'aria-label': '顯示版本', onchange: () => { pick.blur(); picked = pick.value; load(picked); } }, V.versions.map(x => h('option', { value: x.id }, x.name + (x.mb ? '（' + x.mb + ' MB）' : ''))));
    up.append(h('a', { class: 'btn', href: '#/' }, '← 主畫面'), pick);
    const toggle = (t, on, f) => { const b = h('button', { class: 'btn', type: 'button', 'aria-pressed': String(on), onclick: () => { const s = b.getAttribute('aria-pressed') !== 'true'; press(b, s); f(s); } }, t); return b; };
    let paint = null, paintBtn = null;
    if (v && V.recolor) {
      paint = paintPanel(v, V.recolor, A.id);
      paint.hidden = true;
      stage.append(paint);
      paintBtn = toggle('換色', false, s => { paint.hidden = !s; stage.classList.toggle('painting', s); });
      up.append(paintBtn);
    }
    if (V.game) farmInfo().then(F => { if (F && my === route) up.insertBefore(h('a', { class: 'btn', href: '#/play/race', onclick: () => { try { localStorage.setItem('race-car', JSON.stringify(A.id)); } catch (e) { /* 不能存就用上次的車 */ } } }, '開去賽車'), paintBtn ? paintBtn.nextSibling : null); });
    if (stage.requestFullscreen) up.append(h('button', { class: 'btn r full', type: 'button', 'aria-label': '全螢幕', onclick: () => document.fullscreenElement ? document.exitFullscreen() : stage.requestFullscreen() }, h('span', {}, '全螢幕')));

    /** 量按鈕和面板佔多少，主體移到剩下的空位；轉方向、換尺寸、開關面板時都會重算 */
    const narrow = matchMedia('(max-width:900px),(max-height:500px)');
    const fit = () => {
      const open = paint && !paint.hidden, below = open && paint.offsetWidth > stage.clientWidth * .6;
      const t = up.offsetHeight + 12, b = (below ? paint.offsetHeight : down.offsetHeight) + 12;
      stage.style.setProperty('--up', t + 'px');
      stage.style.setProperty('--down', b + 'px');
      if (!v) return;
      v.edge = { t, b };
      v.tight = narrow.matches;
      v.pad = { t: narrow.matches ? t : 0, b: narrow.matches || below ? b : 0, r: open && !below ? paint.offsetWidth + 12 : 0 };
      v.dirty = true;
    };
    const eye = new ResizeObserver(fit);
    [stage, up, down, paint].forEach(x => x && eye.observe(x));

    // 室內場域只掃到裡面，從外面看邊界會糊，所以人只能在裡面走，但看得到窗外的景色；乾淨的模型（outside）可以從外面看
    let setMode = () => {}, runBtn = null;
    const gear = [];                             // 右側「現場設備」的開關
    async function load(id, soft, what) {        // soft：在背景換，畫面照常可以操作；what：進度要寫的名稱
      const ver = V.versions.find(x => x.id === id) || first, no = ++turn;
      quiet = what || (soft ? ver.name.split('，').pop() + '版' : '');
      tell('');
      if (!soft) { pick.value = ver.id; text.dataset.t = '載入' + ver.name; say(text.dataset.t + '…', 0); }
      mark(ver === best);
      try {
        if (!await v.show(shown(ver))) return null;            // 又按了別的，由後面那次接手
        current = ver;
        pick.value = ver.id;
        setMode(ver);
        if (ver === best) setTimeout(() => { if (my === route && current === best && no === turn) { failed = false; mark(false); } }, 6000);
        const can = ver.paint || ver.layers.length === 1 && ver.layers[0].type === 'splat';
        if (paintBtn) { paintBtn.hidden = !can; if (!can) { paint.hidden = true; stage.classList.remove('painting'); press(paintBtn, false); } }
        if (runBtn) { runBtn.hidden = !ver.paint; if (!ver.paint && runBtn.getAttribute('aria-pressed') === 'true') runBtn.click(); }      // 原始掃描不能動
        quiet = '';
        if (soft) tell(''); else say('');
        return true;
      } catch (e) {
        console.error(e);
        if (my !== route || no !== turn) return null;
        quiet = '';
        mark(false);
        if (what) tell(what + '沒有載完，請再按一次。', 7000); else if (soft) tell('高清版沒有載完，先用標準版。可以從左上角再選一次。', 7000); else say(ver.name + '載入失敗：' + e.message + ' 可以從左上角再選一次。');
        return false;
      }
    }

    /** 換上高清版後太慢，就退回標準版 */
    async function watch(slow) {
      const no = turn;
      const after = await v.pace();
      if (my !== route || no !== turn || after < 140) return;
      weak = true;
      if (await load(safe.id, true)) tell(slow, 7000);
    }

    /** 疊在實拍場域上的模擬東西。預設都關著，打開才下載 */
    function simulate(calm) {
      const sizes = L => ' ' + Math.max(.1, L.reduce((a, l) => a + ((A.files.find(f => f.path === l) || {}).bytes || 0), 0) / 1e6).toFixed(1) + ' MB';
      const choose = (name, states, run) => {        // 下方的開關鈕，和右側的選單連在一起
        let last = states[states.length > 2 ? 2 : 1].at, now = 0;
        const list = h('select', { onchange: e => { e.target.blur(); set(+e.target.value); } }, states.map(s => h('option', { value: s.at }, s.name)));
        const btn = toggle(name, false, s => set(s ? last : 0));
        const set = async at => {
          if (at) last = at;
          list.value = at; press(btn, !!at);
          btn.disabled = list.disabled = true;
          quiet = name;
          try { await run(at); now = at; } catch (e) { console.error(e); list.value = now; press(btn, !!now); tell(name + '沒有載完，請再按一次。', 6000); }
          quiet = '';
          btn.disabled = list.disabled = false;
        };
        btn.classList.add('sim'); down.insertBefore(btn, down.querySelector('button:not(.out):not(.sim)'));        // 排在視角前面
        gear.push(h('label', {}, name, list));
      };
      let flock = null, ground = null, spread = false;
      if (M.flock) {
        const F = M.flock, files = F.files.map(f => dir + f);
        const people = () => {                       // 雞會讓開的點：走路的人，或正在開的車
          const c = v.car, q = [];
          if (c && !c.hang) { const [x, y, , a] = c.pose, B = c.box; for (let k = B[0]; k <= B[3] + .3; k += .45) q.push([x + Math.cos(a) * Math.min(k, B[3]), y + Math.sin(a) * Math.min(k, B[3]), (B[4] - B[1]) / 2]); }
          if (v.inside && !v.follow) { const e = v.cam().e; q.push([e[0], e[1], 0]); }
          return q;
        };
        choose(F.name, [{ at: 0, name: '關' }, ...F.states], async n => {
          flock = null; v.sim = null;
          if (!n) return v.dropCrowd('flock');
          tell('載入模擬雞…');
          const [X, G] = await Promise.all([v.crowd('flock', files, { shadow: .17 }), ground || json(dir + F.ground)]);
          if (!X || my !== route) return;
          ground = G;
          flock = IvwFlock.create({ n, area: F.area, occupancy: (A.placement || {}).occupancy, ground: G, pans: G.pans });
          flock.litter = spread;
          const I = new Float32Array(flock.n * 4), J = new Float32Array(flock.n * 4);
          v.sim = dt => {
            flock.step(dt, people());
            const D = flock.data, X2 = flock.mix;
            for (let i = 0; i < flock.n; i++) { for (let k = 0; k < 4; k++) I[i * 4 + k] = D[i * 6 + k]; J[i * 4] = D[i * 6 + 4]; J[i * 4 + 1] = flock.base[i]; J[i * 4 + 2] = X2[i * 2]; J[i * 4 + 3] = X2[i * 2 + 1]; }
            X.set(I, J, flock.n);
          };
          v.sim(calm ? 0 : .05);
          if (calm) v.sim = null;                    // 系統設定了減少動態效果：雞站著不動
          tell('');
        });
      }
      if (M.litter) choose(M.litter.name, [{ at: 0, name: '關' }, { at: 1, name: '鋪上' }], async n => {
        const L = M.litter;
        if (n) tell('鋪墊料…');
        if (!await v.setGround(n ? { mesh: dir + L.mesh, color: new URL(dir + L.color, location.href).href, normal: new URL(dir + L.normal, location.href).href, tile: L.tile, cut: L.cut, area: L.area } : null)) return;
        tell('');
        spread = !!n;
        if (flock) flock.litter = spread;
      });
      if (M.tomato) {
        const F = M.tomato;
        let rows = null;
        choose(F.name, [{ at: 0, name: '關' }, ...F.states], async n => {
          if (!n) return F.files.forEach((_, k) => v.dropCrowd('fruit' + k));
          tell('載入模擬番茄…');
          const L = await Promise.all([rows || json(dir + F.rows), ...F.files.map((f, k) => v.crowds['fruit' + k] || v.crowd('fruit' + k, [dir + f], { gloss: k < 3 ? .5 : 0 }))]);
          rows = L.shift();
          const D = IvwTomato.create({ rows, amount: n }).data, pick2 = F.files.map(() => []);
          for (let i = 0; i < D.length; i += 6) pick2[D[i + 5]].push(i);
          L.forEach((X, k) => { const q = pick2[k], I = new Float32Array(q.length * 4), J = new Float32Array(q.length * 4); q.forEach((i, m) => { for (let a = 0; a < 4; a++) I[m * 4 + a] = D[i + a]; J[m * 4] = D[i + 4]; }); X.set(I, J, q.length); });
          tell('');
        });
      }
    }

    if (v) {
      v.dimBox = V.box;
      v.shadow = A.type === 'vehicle' && !(A.placement || {}).hang_m ? V.box : null;      // 吊著的車腳下沒有影子
      v.recolor = V.recolor;
      v.spinRange = V.spin_range || null;
      v.limit = A.type === 'vehicle' ? { near: .25, far: 12, low: (A.placement || {}).hang_m ? -1.3 : 0, box: [-1.5, -1.5, -.2, 1.5, 1.5, 1.6].map((x, i) => x * Math.max(1, A.dimensions_m.length / 1.5)) }
        : { near: .4, far: 60, box: [V.box[0] - 3, V.box[1] - 3, -.5, V.box[3] + 3, V.box[4] + 3, V.box[5] + 2] };
      // 下方：視角與開關
      let outBtn = null;
      if (O) {
        const mb = L => Math.max(1, Math.round(L.reduce((a, l) => a + ((A.files.find(f => f.path === l.file) || {}).bytes || 0), 0) / 1e6));
        outBtn = toggle('外部環境 +' + mb(phone ? O.lite : O.hd) + ' MB', false, async s => {
          out = s;
          outBtn.disabled = true;
          const ok = await load(picked || (thrifty || weak || failed ? first.id : best.id), true, s ? '外部環境' : '內部');
          outBtn.disabled = false;
          if (ok === false && out === s) { out = !s; press(outBtn, out); }
          else if (ok && s && phone) tell('外部環境比較大，建議用電腦看。', 5000);
        });
        outBtn.classList.add('out');
        down.append(outBtn);
      }
      const views = V.views.map(w => { const b = h('button', { class: 'btn', type: 'button', onclick: () => { if (spin) press(spin, false); if (roof && w.roof !== undefined) setRoof(w.roof); v.go([w.az, w.el, w.dist, w.target]); } }, w.name); down.append(b); return { w, b }; });
      let roof = null;
      const setRoof = s => { press(roof, s); v.clip = v.inside || s ? null : V.clip_z; v.dirty = true; };
      if (V.clip_z) { roof = toggle(V.clip_xy ? '屋頂和外圍' : '屋頂', false, setRoof); down.append(roof); v.clip = V.clip_z; v.clipXY = V.clip_xy || null; }
      const dims = toggle('尺寸', false, s => { const d = A.dimensions_m; v.dims = s ? ['長 ' + cm(d.length), '寬 ' + cm(d.width), '高 ' + cm(d.height)] : null; v.dirty = true; });
      down.append(dims);
      let tags = null;
      if (V.labels && V.labels.length) down.append(tags = toggle('標示', false, s => { v.labels = s ? V.labels.filter(l => out || !l.out) : null; if (s) v.stop(); v.dirty = true; }));
      const calm = matchMedia('(prefers-reduced-motion: reduce)').matches, auto = A.type === 'vehicle' && !calm;
      if (V.tour) {                              // 戶外環道：自動沿著路走一圈
        const tour = toggle('自動走一圈', false, s => { if (s) { press(spin, false); v.setTour(V.tour); press(tour, true); } else v.setTour(null); });
        v.o.onTour = () => press(tour, false);
        down.insertBefore(tour, down.firstChild);
      }
      spin = toggle('自動旋轉', auto, s => { v.anim = null; v.spin = s; });
      down.append(spin);
      if (V.lift) {                              // 可以升降的管線，像選車子一樣選高度
        const F = V.lift, on = !calm;
        v.lift = { lines: F.lines, at: F.start, to: F.start };
        const make = () => h('select', { 'aria-label': F.name + '的高度', onchange: e => { e.target.blur(); set(+e.target.value); } }, F.states.map(s => h('option', { value: s.at }, (F.short || F.name) + '：' + s.name)));
        const pair = [make(), h('select', { onchange: e => { e.target.blur(); set(+e.target.value); } }, F.states.map(s => h('option', { value: s.at }, s.name)))];
        const set = at => { pair.forEach(x => { x.value = at; }); v.setLift(at, !on); };
        pair.forEach(x => { x.value = F.start; });
        up.insertBefore(pair[0], pick.nextSibling);
        gear.push(h('label', {}, F.name, pair[1]));
      }
      if (V.run) {                               // 運作模式：吊在一段短滑軌上來回走
        const R = V.run;
        let t = 0;
        const run = toggle(R.name, false, async s => {
          run.disabled = true;
          try {
            if (!await v.setExtra(s ? dir + R.file : null)) return;
            t = 0;
            v.at0 = [0, 0, 0, 0];
            v.sim = s && !calm ? dt => { t += dt; const T = 4 * R.reach / R.speed, u = t / T + .25, w = Math.abs(u - Math.floor(u) - .5) * 4 - 1, k = Math.sin(w * Math.PI / 2); v.at0 = [-k * R.reach, 0, 0, 0]; } : null;      // 兩端慢慢停、慢慢起步
            [dims, tags].forEach(b => { if (b) { b.hidden = s; if (s && b.getAttribute('aria-pressed') === 'true') b.click(); } });
            press(spin, false);
            const w = s ? R.view : V.views[0];
            v.go([w.az, w.el, w.dist, w.target]);
          } catch (e) { console.error(e); press(run, !s); tell(R.name + '沒有載完，請再按一次。', 6000); }
          finally { run.disabled = false; }
        });
        down.insertBefore(run, down.firstChild);
        runBtn = run;
      }
      if (M) simulate(calm);
      const hint = h('p', { class: 'hint' }, matchMedia('(pointer: coarse)').matches ? '搖桿走路，單指拖曳轉頭' : '方向鍵走路，滑鼠拖曳轉頭');
      v.cv.addEventListener('pointerdown', () => hint.remove(), { once: true });
      let mode = null;
      setMode = ver => {
        const on = !!V.inside && !ver.outside;
        const wide = on && out, key = on + '|' + wide, was = mode;
        if (mode === key) return;
        mode = key;
        if (outBtn) outBtn.hidden = !on;
        v.inside = on ? V.inside : null;
        v.setWalk(wide ? O.walk : on && V.walk || null);
        v.sky = wide || on && !!V.sky;
        v.reach = V.reach || 0;
        if (tags && v.labels) v.labels = V.labels.filter(l => out || !l.out);
        views.forEach(x => { x.b.hidden = !!V.inside && !!x.w.inside !== on || !!x.w.out && !wide; });
        panel();
        if (on && hint.parentNode === null && !v.moved) stage.append(hint);
        hint.hidden = !on;
        v.moved = true;
        dims.hidden = on;                       // 尺寸線畫在外框，站在裡面看不到
        if (on && v.dims) { v.dims = null; press(dims, false); }
        if (roof) { roof.hidden = on; setRoof(on); }
        const eye = v.cam().e, B = V.inside, stay = !wide && was === 'true|true' && eye[0] >= B[0] && eye[0] <= B[3] && eye[1] >= B[1] && eye[1] <= B[4];
        if (stay) { v.keep(); return; }              // 關掉外部環境時人已經在裡面，就不換位置
        const s = (wide && views.find(x => x.w.out) || views.find(x => !x.b.hidden)).w;
        v.go([s.az, s.el, s.dist, s.target], true);
        if (auto) v.spin = true;
      };
      setMode(first);
      v.spin = auto;
      const instant = !failed && !thrifty;      // 直接開高清；只有省流量，或這台裝置上次開高清時當掉，才用標準版
      const cover = picture(h('img', { class: 'cover', alt: '' }), 'src', dir + V.thumb);      // 等的時候先看封面
      stage.prepend(cover);
      load(instant ? best.id : first.id).then(async ok => {
        if (ok === false && instant && safe && my === route) ok = await load(safe.id);      // 高清載不下來：先給標準版
        cover.classList.add('gone');
        setTimeout(() => cover.remove(), 500);
        if (!ok || my !== route) return;
        await parked();
        if (my !== route) return;
        if (safe) { if (current === best) await watch('這台裝置比較慢，改用標準版。左上角可以改選高清。'); else tell(failed ? '這台裝置開高清版時中斷過，先用標準版。左上角可以再選。' : thrifty ? '手機開了省流量或網路很慢，先用標準版。左上角可以改選高清。' : '高清版沒有載完，先用標準版。左上角可以再選一次。', 7000); weak = weak || thrifty; }
        if (my !== route || thrifty) return;
        const S = M ? [...(M.flock ? M.flock.files : []), ...(M.tomato ? M.tomato.files : []), ...(M.litter ? [M.litter.mesh, M.litter.color, M.litter.normal] : [])] : [];      // 開關要用的檔也先載好，按下去就有
        ahead.add(need(A, entry.path, S.map(file => ({ file }))));
        if (V.run) ahead.add(need(A, entry.path, [V.run]));
        for (const f of M ? [M.flock && M.flock.ground, M.tomato && M.tomato.rows] : []) if (f) json(dir + f).catch(() => {});
        if (O && !handy) ahead.add(need(A, entry.path, O.hd));
        if (A.type === 'field') for (const c of catalog.assets.filter(a => a.type === 'vehicle')) json(c.path + '/asset.json').then(C => { if (my === route) ahead.add(need(C, c.path, (C.preview.versions.find(x => x.place) || C.preview.versions[0]).layers)); }, () => {});
      });
    }

    // 右側資料
    const d = A.dimensions_m, rows = [['長 × 寬 × 高', dimText(d)], ...(A.specs || []), ['掃描日期', A.scan_date], ['單位與方向', '公尺；Z 向上；' + A.axes]];
    side.append(h('a', { class: 'back', href: '#/' }, '← 回到全部'), h('h1', {}, A.name.zh), h('p', { class: 'en' }, A.name.en), A.summary ? h('p', {}, A.summary.zh) : '',
      h('section', {}, h('h2', {}, '尺寸與資料'), h('table', {}, h('tbody', {}, rows.map(r => h('tr', {}, h('th', { scope: 'row' }, r[0]), h('td', {}, r[1])))))));

    if (gear.length) side.append(h('section', {}, h('h2', {}, '現場設備'), h('div', { class: 'place' }, gear)));
    let check = () => {};
    if (A.type === 'field' && v) {
      const cars = catalog.assets.filter(a => a.type === 'vehicle');
      controls();
      if (cars.length) carTools(cars);
    }

    /** 左下角的操作區：電腦顯示方向鍵，手機顯示搖桿；有車時可以切換開車或走路 */
    function controls() {
      const knob = h('i'), stick = h('div', { class: 'stick', role: 'group', 'aria-label': '搖桿，也可以用鍵盤方向鍵' }, h('span', {}, '前進'), h('span', {}, '後退'), knob);
      let held = null;
      const steer = (x, y) => {
        const n = Math.hypot(x, y), k = n > 1 ? 1 / n : 1, soft = t => Math.abs(t) < .14 ? 0 : (t - Math.sign(t) * .14) / .86;
        knob.style.transform = 'translate(' + x * k * 38 + 'px,' + y * k * 38 + 'px)';
        v.stick = [soft(-y * k), soft(x * k)];
      };
      const push = e => { const r = stick.getBoundingClientRect(); steer((e.clientX - r.left - r.width / 2) / (r.width * .36), (e.clientY - r.top - r.height / 2) / (r.height * .36)); };
      stick.addEventListener('pointerdown', e => {
        e.preventDefault();
        held = e.pointerId;
        try { stick.setPointerCapture(held); } catch (_) { /* 模擬事件 */ }
        v.stop();
        push(e);
      });
      stick.addEventListener('pointermove', e => { if (e.pointerId === held) push(e); });
      for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) stick.addEventListener(t, e => { if (e.pointerId === held) { held = null; steer(0, 0); } });
      stick.addEventListener('contextmenu', e => e.preventDefault());
      const ARROWS = [['arrowup', '↑', '前進'], ['arrowleft', '←', '左轉'], ['arrowdown', '↓', '後退'], ['arrowright', '→', '右轉']];
      const arrows = ARROWS.map(([k, t, label]) => {
        const b = h('button', { type: 'button', class: 'key ' + k, tabindex: -1, 'aria-label': label }, t);
        b.addEventListener('pointerdown', e => { e.preventDefault(); try { b.setPointerCapture(e.pointerId); } catch (_) { /* 模擬事件 */ } v.hold(k, true); });
        for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(n, () => v.hold(k, false));
        b.addEventListener('contextmenu', e => e.preventDefault());
        return b;
      });
      const pad = h('div', { class: 'arrows', role: 'group', 'aria-label': '方向鍵' }, arrows);
      lit = K => arrows.forEach((b, i) => b.classList.toggle('on', K.has(ARROWS[i][0])));

      const drive = h('button', { class: 'btn', type: 'button', onclick: () => v.follow || v.setFollow(true) }, '開車'), walk = h('button', { class: 'btn', type: 'button', onclick: () => v.setFollow(false) });
      const who = h('div', { class: 'who', role: 'group', 'aria-label': '切換控制對象' }, drive, walk);
      let keys = matchMedia('(pointer: fine)').matches;
      try { const kept = localStorage.getItem('ivw-control'); if (kept) keys = kept === 'keys'; } catch (e) { /* 不能存就用預設 */ }
      const change = h('button', { class: 'swap', type: 'button', onclick: () => { keys = !keys; try { localStorage.setItem('ivw-control', keys ? 'keys' : 'stick'); } catch (e) { /* 同上 */ } v.stick = [0, 0]; panel(); } });
      const cams = h('div', { class: 'who cams', role: 'group', 'aria-label': '換鏡頭，也可以按 C' });
      let shownCams = '';
      const box = h('div', { class: 'pad', hidden: true }, cams, who, pad, stick, change);
      stage.append(box);
      panel = () => {
        const f = !!v.follow;
        box.hidden = !v.car && !v.inside;          // 從外面環繞看、又沒有車時用不到
        who.hidden = !v.car;
        walk.textContent = v.inside ? '走路' : '環繞看';
        press(drive, f);
        cams.hidden = !f;
        if (f) {
          const L = v.views, k = L.join();
          if (k !== shownCams) { shownCams = k; cams.replaceChildren(...L.map(([id, t]) => h('button', { class: 'btn', type: 'button', 'data-cam': id, onclick: () => v.setFollow(true, id) }, t))); }
          [...cams.children].forEach(b => press(b, b.dataset.cam === v.follow.name));
        }
        press(walk, !f);
        pad.hidden = !keys || (!f && !v.inside);
        stick.hidden = keys || (!f && !v.inside);
        change.hidden = pad.hidden && stick.hidden;
        change.textContent = keys ? '改用搖桿' : '改用方向鍵';
      };
      chase = s => { if (s) { if (spin) press(spin, false); stage.querySelectorAll('.hint:not(.note)').forEach(x => x.remove()); } panel(); };
      panel();
    }

    /** 選一台車放進場域開 */
    function carTools(cars) {
      const state = h('p', { class: 'state', role: 'status' }, '選一台車放進來，就能用方向鍵或搖桿開。');
      const options = () => [h('option', { value: '' }, '沒有車'), ...cars.map(c => h('option', { value: c.path }, c.name.zh))];
      const quick = h('select', { 'aria-label': '選一台車放進來' }, h('option', { value: '' }, '放一台車…'), cars.map(c => h('option', { value: c.path }, c.name.zh)), h('option', { value: '-', hidden: true }, '移走車輛'));
      const sel = h('select', {}, options()), rot = h('input', { type: 'range', min: -180, max: 180, step: 5, value: 0 });
      const area = A.placement || {}, b = area.bounds;
      let name = '', wide = 0, sizeText = '';
      v.area = b || null;
      v.setRail(area.rail);
      check = () => {
        if (!v.car) return;
        rot.disabled = v.car.s !== undefined;
        if (rot.disabled) {                        // 走滑軌的車
          const R = v.rail, m = (v.car.s - R.ends[0]).toFixed(1) + '／' + (R.ends[1] - R.ends[0]).toFixed(0) + ' 公尺';
          v.carState = { hit: false, text: '滑軌 ' + m };
          state.className = 'state ok';
          state.textContent = name + '：吊在 C 型滑軌上，只能沿著軌道前進後退。目前走到 ' + m + '，最低點離地 ' + v.car.hang.toFixed(2) + ' 公尺。';
          rot.value = Math.round(v.car.pose[3] * 180 / Math.PI);
          return;
        }
        if (v.car.hang) {                          // 吊在軌道上的車：地上的東西擋不到它，不比對障礙
          v.carState = { hit: false, text: '吊掛，離地 ' + v.car.hang.toFixed(2) + ' 公尺｜' + sizeText };
          state.className = 'state ok';
          state.textContent = name + '：吊在軌道的高度，最低點離地約 ' + v.car.hang.toFixed(2) + ' 公尺。沒有比對高處的橫梁和管線。';
          rot.value = Math.round(v.car.pose[3] * 180 / Math.PI);
          return;
        }
        const Q = corners(v.car.box, v.car.pose), hit = (area.obstacles || []).find(o => overlap(Q, o.rect));
        const out = b && Q.some(q => q[0] < b[0] || q[0] > b[2] || q[1] < b[1] || q[1] > b[3]);
        const low = v.lift && (area.lines || []).find(l => v.car.box[5] > l.bottom - V.lift.lines[l.line].down * v.lift.to && overlap(Q, l.rect));
        const bad = low ? '碰到' + low.name + (v.car.box[5] < low.bottom && v.lift.to ? '，把它收起來就能過' : '，車子太高') : hit ? '碰到' + hit.name : out ? '超出場域範圍' : area.occupancy && blocked(area.occupancy, v.car.box, v.car.pose) ? '碰到現場的東西' : '';
        v.carState = { hit: !!bad, text: (bad || '放得下') + '｜' + sizeText };
        const lanes = (area.lanes || []).filter(l => l.clear_m < wide).length, n = (area.lanes || []).length;
        const text = name + (bad ? '：' + bad + '。' : '：這個位置放得下。') + (n ? (lanes === n ? '車寬 ' + Math.round(wide * 100) + ' 公分，' + n + ' 條走道都比車窄，開不進去。' : '車寬 ' + Math.round(wide * 100) + ' 公分，' + n + ' 條走道有 ' + (n - lanes) + ' 條夠寬。') : '');
        if (state.textContent !== text) { state.className = 'state ' + (bad ? 'hit' : 'ok'); state.textContent = text; }
        rot.value = Math.round(v.car.pose[3] * 180 / Math.PI);
      };

      const drop = () => {
        v.dropCar();
        v.carState = null;
        panel();
        sel.value = quick.value = '';
        quick.lastChild.hidden = true;
        state.className = 'state';
        state.textContent = '已移走。';
        v.dirty = true;
      };
      const put = async (path, calm) => {          // calm：場域自己放的車，不蓋住畫面，也不搶走控制
        if (!path || path === '-') return drop();
        sel.disabled = quick.disabled = true;
        try {
          const dir2 = path + '/', C = await json(dir2 + 'asset.json');
          C.dir = dir2;
          let ver = C.preview.versions.find(x => x.place) || C.preview.versions[0];
          if (weak) ver = C.preview.versions.filter(x => x.layers[0].type === ver.layers[0].type).reduce((a, x) => x.mb < a.mb ? x : a, ver);
          const hang = (C.placement || {}).hang_m || 0, s = (hang && (area.hang || {})[C.id]) || area.spawn || [0, 0, 0], d2 = C.dimensions_m;
          if (!calm) text.dataset.t = '載入' + C.name.zh;
          if (calm) quiet = C.name.zh; else say(text.dataset.t + '…', 0);
          name = C.name.zh;
          wide = d2.width;
          sizeText = dimText(d2);
          if (!await v.placeCar(layersOf(C, ver), C.preview.box, [s[0], s[1], (area.floor_z || 0) + hang, s[2] * Math.PI / 180], hang, C.preview.eyes)) return;
          if (hang && area.rail && area.rail.cars.includes(C.id)) v.toRail(area.rail.ends[0]);
          if (calm) { quiet = ''; tell(''); } else say('');
          sel.value = quick.value = path;
          quick.lastChild.hidden = false;
          panel();
          check();
          if (calm) return;
          stage.querySelectorAll('.hint:not(.note)').forEach(x => x.remove());
          v.setFollow(true);
        } catch (e) { console.error(e); if (calm) { quiet = ''; tell(''); } else if (my === route) { say('車輛載入失敗：' + e.message); if (!v.car) sel.value = quick.value = ''; } }
        finally { sel.disabled = quick.disabled = false; }
      };
      sel.onchange = () => { sel.blur(); put(sel.value); };
      quick.onchange = () => { quick.blur(); put(quick.value); };
      rot.onchange = () => rot.blur();
      rot.oninput = () => { if (!v.car) return; v.car.pose[3] = rot.value * Math.PI / 180; v.touch(); check(); };
      up.insertBefore(quick, pick.nextSibling);
      if (area.rail && area.rail.auto) { const c = cars.find(x => x.id === area.rail.auto); parked = c ? () => v.car ? null : put(c.path, true) : parked; }
      side.append(h('section', {}, h('h2', {}, '放一台車進來開'), h('div', { class: 'place' }, h('label', {}, '車輛', sel), h('label', {}, '轉方向', rot), state, h('p', { class: 'tip' }, '電腦按方向鍵開車，手機推搖桿。左下角可以切換「開車」和「走路」，開車時可以換鏡頭（鍵盤按 C）。拖曳畫面是轉頭看，不會動到車。'))));
    }

    if (A.isaac && !vault) side.append(h('section', {}, h('h2', {}, '在 Isaac Sim 使用'), h('ol', {}, h('li', {}, 'File → Open，開啟 ', h('code', {}, dir + A.isaac.open), '。'), (A.isaac.steps || []).map(t => h('li', {}, t)))));

    const files = A.files.filter(f => f.kind !== 'preview' && f.kind !== 'video');
    const row = f => {
      const big = f.storage === 'release', b = h('a', { class: 'btn', href: dir + f.path, download: f.path.split('/').pop() }, '下載');
      const box = h('div', { class: 'file' }, h('span', {}, f.title), h('small', {}, f.path + '，' + size(f.bytes) + (big ? '，大檔' : '')), b);
      if (big) b.addEventListener('click', async e => {     // 大檔不一定在這台電腦，按了才檢查
        if (b.dataset.ok) return;
        e.preventDefault();
        const r = await fetch(b.href, { method: 'HEAD' }).catch(() => ({ ok: false }));
        if (!r.ok) return b.replaceWith(h('em', { role: 'status' }, '不在這台電腦，下載方式看 README'));
        b.dataset.ok = '1';
        b.click();
      });
      return box;
    };
    if (!vault) side.append(h('section', {}, h('h2', {}, '下載檔案'), files.map(row)));
    const mv = A.files.find(f => f.kind === 'video');
    if (mv) {
      const film = picture(h('video', { src: vault ? null : dir + mv.path, controls: !vault, preload: 'none', playsinline: true }), 'poster', dir + (mv.poster || V.thumb));
      const get = vault ? h('button', { class: 'btn', type: 'button', onclick: async () => {     // 影片要整支下載才能解密，按了才載入
        get.disabled = true;
        try {
          const u = await vault.url(dir + mv.path, p => { get.textContent = Math.round(p * 100) + '%'; });
          if (my !== route) return URL.revokeObjectURL(u);
          film.src = u;
          film.controls = true;
          get.remove();
          film.play().catch(() => {});
        } catch (e) { console.error(e); get.disabled = false; get.textContent = '再試一次'; }
      } }, '載入影片') : h('a', { class: 'btn', href: dir + mv.path, download: mv.path.split('/').pop() }, '下載');
      side.append(h('section', {}, h('h2', {}, '影片'), film, h('div', { class: 'file' }, h('span', {}, mv.title), h('small', {}, (vault ? '' : mv.path + '，') + size(mv.bytes)), get)));
    }
    if (A.notes && A.notes.length) side.append(h('section', {}, h('h2', {}, '使用前要知道'), h('ul', {}, A.notes.map(t => h('li', {}, t)))));
    window.IVW = { viewer: v, asset: A, load, current: () => current };
  }

  // 圖案：[名稱, 畫法, 顏色…]。畫法的編號對應 viewer.js 的 dye()
  const PATTERN = {
    forest: ['森林迷彩', 2, '#5b6b3a', '#2f3f22', '#8a7448', '#1c1f1a'],
    desert: ['沙漠迷彩', 2, '#d2bd90', '#a98a5c', '#80613f', '#ece0c0'],
    snow: ['雪地迷彩', 2, '#eef1f3', '#b3bac2', '#7d858e', '#4e555d'],
    navy: ['海洋迷彩', 2, '#2a6496', '#123456', '#7fa9cc', '#0c1826'],
    pixel: ['數位迷彩', 3, '#66754a', '#36452b', '#a39a78', '#1d211b'],
    city: ['都市數位', 3, '#9aa1a8', '#5c636b', '#d5d9dd', '#2a2e33'],
    warn: ['警示斜紋', 4, '#f2b807', '#191b1e'],
    check: ['棋盤格', 5, '#eceef0', '#1b1d20'],
    tiger: ['虎紋', 6, '#e8801b', '#17181a'],
    dusk: ['漸層', 7, '#7b2ff7', '#f0386b', '#ffb400']
  };
  const rgb = c => [1, 3, 5].map(k => parseInt(c.slice(k, k + 2), 16) / 255);

  /** 圖案的小預覽，只是示意 */
  function chip(P) {
    const e = h('canvas', { width: 34, height: 34, 'aria-hidden': 'true' }), g = e.getContext('2d'), m = P[1], c = P.slice(2);
    const hash = (x, y) => { const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return v - Math.floor(v); };
    const noise = (x, y) => { const a = Math.floor(x), b = Math.floor(y), s = t => t * t * (3 - 2 * t), u = s(x - a), v = s(y - b); return (hash(a, b) * (1 - u) + hash(a + 1, b) * u) * (1 - v) + (hash(a, b + 1) * (1 - u) + hash(a + 1, b + 1) * u) * v; };
    const at = (x, y) => {
      if (m === 4) return c[((x + y) / 8 | 0) % 2];
      if (m === 5) return c[((x / 4 | 0) + (y / 4 | 0)) % 2];
      if (m === 6) return Math.sin(x * .55 + 5 * noise(x / 9, y / 9)) > .2 ? c[1] : c[0];
      if (m === 3) { x = (x / 4 | 0) * 4; y = (y / 4 | 0) * 4; }
      return noise(x / 7 + 31, y / 7) > .68 ? c[3] : noise(x / 8 + 17, y / 8) > .6 ? c[2] : noise(x / 9, y / 9) > .5 ? c[1] : c[0];
    };
    if (m === 7) { const G = g.createLinearGradient(0, 0, 34, 0); c.forEach((x, i) => G.addColorStop(i / 2, x)); g.fillStyle = G; g.fillRect(0, 0, 34, 34); return e; }
    for (let y = 0; y < 34; y++) for (let x = 0; x < 34; x++) { g.fillStyle = at(x, y); g.fillRect(x, y, 1, 1); }
    return e;
  }

  /** 換色面板：先選部位，再點顏色或圖案。「進階配色」的每個零件收在部位選單的下半部。
      小螢幕只有兩排：上排是分頁和部位，下排是目前分頁的選項 */
  function paintPanel(v, R, id) {
    const now = {}, CH = ['', ...SWATCH];                 // now：零件編號 → '#顏色' 或圖案代號
    const every = [...new Set(R.groups.flatMap(g => g.parts))];
    const spots = [{ name: '整台漆面', parts: every }, ...R.groups, ...(R.more || [])], head = 1 + R.groups.length;
    let cur = spots[1];
    const dye = (parts, c) => {
      parts.forEach(i => {
        const P = PATTERN[c];
        if (c) { now[i] = c; v.colors[i] = P ? { mode: P[1], set: P.slice(2).map(rgb) } : { mode: 1, set: [rgb(c)] }; } else { delete now[i]; delete v.colors[i]; }
      });
      v.dirty = true;
      try { localStorage.setItem('ivw-paint-' + id, JSON.stringify(now)); } catch (e) { /* 不能存就只在這頁有效 */ }       // 賽車遊戲會用這套塗裝
      sync();
    };
    const tint = CH.map(c => h('button', { class: 'sw', type: 'button', 'aria-label': c || '原色', title: c || '原色', style: c ? 'background:' + c : null, onclick: () => dye(cur.parts, c) }, c ? '' : '原'));
    const own = h('input', { class: 'sw own', type: 'color', value: '#c8102e', 'aria-label': '自訂顏色', title: '自訂顏色' });
    own.addEventListener('input', () => dye(cur.parts, own.value));
    const keys = Object.keys(PATTERN), pats = keys.map(k => h('button', { class: 'btn pat', type: 'button', onclick: () => dye(cur.parts, now[cur.parts[0]] === k ? '' : k) }, chip(PATTERN[k]), PATTERN[k][0]));
    const looks = (R.looks || []).map(l => h('button', { class: 'btn', type: 'button', onclick: () => {
      if (l.colors.some(c => c)) R.groups.forEach((g, i) => dye(g.parts, l.colors[i])); else dye(Object.keys(now), '');       // 原色：連進階改過的也還原
    } }, l.name));
    const sync = () => {
      const c = now[cur.parts[0]] || '', same = cur.parts.every(i => (now[i] || '') === c), plain = c[0] === '#';
      tint.forEach((x, k) => press(x, same && CH[k] === c));
      own.classList.toggle('on', same && plain && !CH.includes(c));
      if (same && plain && c !== own.value) own.value = c;       // 打開調色盤時從目前的顏色開始調
      pats.forEach((x, k) => press(x, same && keys[k] === c));
    };
    const opt = (g, i) => h('option', { value: i }, g.name);
    const spot = h('select', { 'aria-label': '選部位', onchange: () => { cur = spots[spot.value]; spot.blur(); sync(); } },
      h('optgroup', { label: '常用部位' }, spots.slice(0, head).map(opt)), R.more ? h('optgroup', { label: '進階配色，單一零件' }, R.more.map((g, i) => opt(g, i + head))) : null);
    spot.value = 1;
    const panes = [['顏色', 'tint', [...tint, own]], ['圖案', 'pats', pats], ['整套', 'looks', looks]].filter(p => p[2].length);
    const box = h('div', { class: 'paint', role: 'group', 'aria-label': '換色' });
    const tabs = panes.map(([t, k]) => h('button', { class: 'btn', type: 'button', onclick: () => show(k) }, t));
    const strips = panes.map(([t, k, kids]) => h('div', { class: 'strip ' + k }, h('b', {}, t), kids));
    const show = k => { box.dataset.tab = k; panes.forEach((p, i) => { press(tabs[i], p[1] === k); strips[i].classList.toggle('on', p[1] === k); }); };
    box.append(h('div', { class: 'head' }, h('div', { class: 'tabs' }, tabs), spot), ...strips);
    show('tint');
    sync();
    return box;
  }

  /** 網頁更新後，開著的分頁或瀏覽器留著的舊程式會看不懂新資料。發現有新版就重新載入一次 */
  const mine = (/[?&]v=(\w+)/.exec((document.querySelector('script[src*="app.js"]') || {}).src || '') || [])[1];
  async function newer() {
    if (!vault || !mine) return;
    try {
      const m = /vault\.js\?v=(\w+)/.exec(await (await fetch(location.pathname, { cache: 'no-store' })).text());
      if (!m || m[1] === mine || sessionStorage.getItem('ivw-new') === m[1]) return;
      sessionStorage.setItem('ivw-new', m[1]);          // 同一版只重來一次，不會一直重新整理
      location.reload();
    } catch (e) { /* 沒有網路就用現在的 */ }
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !document.getElementById('farm-root')) newer(); });

  // ---------- 路由 ----------
  async function go() {
    const my = ++route, p = location.hash.replace(/^#\/?/, '');
    document.body.classList.remove('in-asset');
    if (settle) { settle(); settle = null; }
    if (viewer) { viewer.destroy(); viewer = null; }
    window.IVW = null;
    newer();
    try {
      links();
      mark(p);
      if (!p && site && site.kind === 'play') return location.replace('#/play');
      if (!catalog) catalog = await json('catalog.json');
      if (my !== route) return;
      if (!p) { ahead.only(...catalog.assets.map(a => a.path), 'play'); home(); return preload(my); }
      ahead.only(p.split('/')[0] === 'play' ? 'play' : p, ...catalog.assets.filter(a => a.type === 'vehicle').map(a => a.path));      // 車子的檔小，留著給場域放車用
      if (p === 'farm' || /^play(\/\w+)?$/.test(p)) { app.replaceChildren(h('p', { class: 'wait' }, '載入遊戲中…')); return await playFarm(my, p.split('/')[1]); }
      if (/^fleet(\/[\w-]+)?$/.test(p)) { app.replaceChildren(h('p', { class: 'wait' }, '載入中…')); return await fleet(my, p.split('/')[1]); }
      const e = catalog.assets.find(a => a.path === p);
      if (!e) return stopPage('找不到這個項目', '可能已經改名或移除。', h('a', { href: '#/' }, '回到全部'));
      app.replaceChildren(h('p', { class: 'wait' }, '載入中…'));
      await asset(e, my);
    } catch (e) { console.error(e); if (my === route) stopPage('載入失敗', e.message, vault ? '請重新整理再試一次。' : '請用 python tools/check.py 檢查檔案是否完整。'); }
  }

  if (location.protocol === 'file:') stopPage('請改用啟動檔開啟', '瀏覽器不允許直接點開的網頁讀取 3D 模型。', 'Windows：回到資料夾，點兩下 start_windows.bat。', 'Mac 或 Linux：執行 start_mac_linux.sh。');
  else { addEventListener('hashchange', go); go(); }
  window.IvwReady = true;                     // 密碼頁靠這個知道程式有跑起來，沒有就說明原因，不會一直等
})();
