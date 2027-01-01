/* 密碼頁與解密。所有內容都已加密，密碼只在這台裝置上使用，不會送出去。
   格式見 docs/web-password.md */
'use strict';
(() => {
  const app = document.getElementById('app'), S = window.crypto && crypto.subtle, enc = new TextEncoder();
  const HMAC = { name: 'HMAC', hash: 'SHA-256' };
  const hex = u => [...u].map(b => b.toString(16).padStart(2, '0')).join('');
  const bytes = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const el = (tag, attrs, ...kids) => { const e = document.createElement(tag); Object.entries(attrs || {}).forEach(([k, v]) => e.setAttribute(k, v)); e.append(...kids); return e; };
  const Q = '?v=dcafcd4d';                                                  // 產生網頁時換成版本，手機才不會混用新舊程式
  const HOME = new URL(document.documentElement.dataset.home || '.', location.href);      // 程式和金鑰放在哪個網站。其他網站只有入口頁和加密檔
  class WrongKey extends Error {}

  /** 下載一個檔。20 秒沒有任何資料就重來，最多三次；邊收邊放進同一塊記憶體 */
  async function pull(file, onProgress, quit) {
    for (let n = 1; ; n++) {
      const stop = new AbortController(), end = () => stop.abort();
      if (quit) { if (quit.aborted) throw new Error('已取消'); quit.addEventListener('abort', end); }      // 預先載入的檔，離開就不用再下載
      let t = 0;
      const alive = () => { clearTimeout(t); t = setTimeout(() => stop.abort(), 20000); };
      try {
        alive();
        const r = await fetch(file, { cache: 'no-cache', signal: stop.signal, priority: quit ? 'low' : 'auto' });
        if (r.status === 404) throw new WrongKey('找不到檔案');
        if (!r.ok) throw new Error('下載失敗（' + r.status + '）');
        const total = +r.headers.get('Content-Length') || 0;
        if (!r.body) return new Uint8Array(await r.arrayBuffer());
        const rd = r.body.getReader();
        let u = new Uint8Array(total || 65536), at = 0, last = 0;
        for (;;) {
          const { done, value } = await rd.read();
          if (done) break;
          alive();
          if (at + value.length > u.length) { const w = new Uint8Array(Math.max(at + value.length, Math.ceil(u.length * 1.5))); w.set(u.subarray(0, at)); u = w; }
          u.set(value, at);
          at += value.length;
          if (onProgress && total && at - last > total / 50) { last = at; onProgress(Math.min(1, at / total), total); }
        }
        if (onProgress) onProgress(1, at);
        return u.subarray(0, at);
      } catch (e) {
        if (e instanceof WrongKey || quit && quit.aborted) throw e;
        if (n >= 3) throw stop.signal.aborted ? new Error('網路沒有回應，請確認網路後再試。') : e;
        clearTimeout(t);
        await new Promise(ok => setTimeout(ok, 700 * n));
      } finally { clearTimeout(t); if (quit) quit.removeEventListener('abort', end); }
    }
  }

  async function passwordToMaster(password, info) {
    const k = await S.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
    return new Uint8Array(await S.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: bytes(info.salt), iterations: info.iterations }, k, 256));
  }

  async function open(master) {
    const root = await S.importKey('raw', master, HMAC, false, ['sign']);
    const sub = async n => new Uint8Array(await S.sign('HMAC', root, enc.encode(n)));
    const [e, m, n] = await Promise.all([sub('encrypt'), sub('mac'), sub('name')]);
    const aes = await S.importKey('raw', e, 'AES-CBC', false, ['decrypt']);
    const mac = await S.importKey('raw', m, HMAC, false, ['verify']), nam = await S.importKey('raw', n, HMAC, false, ['sign']);
    const base = new URL('.', location.href), pictures = new Map(), spot = [];      // spot：[路徑開頭, 放在哪個網站]，長的排前面
    const rel = u => decodeURIComponent(new URL(u, location.href).pathname.slice(base.pathname.length));

    async function read(url, onProgress, quit) {
      const path = rel(url), id = hex(new Uint8Array(await S.sign('HMAC', nam, enc.encode(path))).subarray(0, 16));
      const at = spot.find(s => path.startsWith(s[0]));
      const u = await pull(new URL((at ? '../' + at[1] + '/' : '') + 'd/' + id + '.bin', HOME).href, onProgress, quit);
      if (u.length < 64) throw new Error('下載中斷，請再試一次');
      const body = u.subarray(0, u.length - 32), digest = new Uint8Array(await S.digest('SHA-256', body)), name = enc.encode(path);
      const seal = new Uint8Array(32 + name.length);
      seal.set(digest);
      seal.set(name, 32);
      if (!await S.verify('HMAC', mac, u.subarray(u.length - 32), seal)) throw new Error('檔案不完整，請重新整理再試');
      return S.decrypt({ name: 'AES-CBC', iv: u.subarray(0, 16) }, aes, u.subarray(16, u.length - 32));
    }
    const kind = p => ({ jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', mp4: 'video/mp4' })[p.split('.').pop().toLowerCase()] || 'application/octet-stream';
    const url = async (p, onProgress) => URL.createObjectURL(new Blob([await read(p, onProgress)], { type: kind(rel(p)) }));
    return {
      sites: [],                                               // 全部網站的清單，最上面的連結用
      /** 檔案分放在好幾個網站，where.json 寫哪個檔在哪裡 */
      place(w) { this.sites = w.sites; spot.push(...Object.entries(w.put).sort((a, b) => b[0].length - a[0].length)); },
      json: async p => JSON.parse(new TextDecoder().decode(await read(p))),
      data: read,                                              // 解密後的內容（ArrayBuffer）
      url,                                                     // 用完要自己 revokeObjectURL
      picture: p => { if (!pictures.has(p)) pictures.set(p, url(p)); return pictures.get(p); }
    };
  }

  const script = src => new Promise((ok, no) => { const s = el('script', { src: new URL(src, HOME).href }); s.onload = ok; s.onerror = () => no(new Error('網頁沒有載入完整，請重新整理')); document.body.append(s); });

  /** keep：密碼對了就先記住，後面不管哪一步出錯，重新整理都不用再輸入 */
  async function start(vault, keep) {
    vault.place(await vault.json('where.json'));               // 密碼不對時，這裡就會失敗
    if (keep) keep();
    window.IvwVault = vault;
    await script('web/viewer.js' + Q);
    await script('web/sim.js' + Q);
    await script('web/app.js' + Q);
    if (!window.IvwReady) throw new Error('網頁沒有載入完整，請重新整理');      // 程式當掉時 onload 一樣會來，要自己檢查
  }

  const stop = (title, text) => app.replaceChildren(el('div', { class: 'stop' }, el('h1', {}, title), el('p', {}, text)));

  /** 密碼頁：固定不動的版面。院徽照官方檔案的形狀和顏色，不改；線條圖示是自己畫的 */
  const NS = 'http://www.w3.org/2000/svg';
  const svg = (cls, box, ...paths) => { const e = document.createElementNS(NS, 'svg'); e.setAttribute('viewBox', box); e.setAttribute('class', cls); e.setAttribute('aria-hidden', 'true'); paths.forEach(([d, c]) => { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); if (c) p.setAttribute('class', c); e.append(p); }); return e; };
  const MARK = [['M.59 0h60v60h-60z', 'w'], ['M.59,0V60h60V0ZM60.21,59.62H45.59V45H60.21Zm0-29.62A30,30,0,0,0,30.6,59.62h-15A45,45,0,0,1,60.21,15Z', 'b']];
  const ICONS = [
    ['溫室', 'M5 41V22a19 15 0 0 1 38 0v19M5 41h38M24 7v34M5 25h38M14.500 10v31M33.500 10v31'],
    ['畜舍', 'M4 21 24 8l20 13M8 18.500V41h32V18.500M18 41V29h12v12M14 23h4M30 23h4M24 14v3'],
    ['農機', 'M9 30V15h13l5 12h12v8M27 27H9M14 15v12M36 27v-9M15 41a6 6 0 1 0 0-12 6 6 0 0 0 0 12M36 41a4.500 4.500 0 1 0 0-9 4.500 4.500 0 0 0 0 9M21 36h10.500'],
    ['機器人', 'M8 41h16M16 41v-7M16 34a4 4 0 1 0 0-8 4 4 0 0 0 0 8M18 26.500 26 13M28.500 13a3.500 3.500 0 1 0-7 0 3.500 3.500 0 0 0 7 0M28.300 14.500 37 21M37 21l5-1M37 21l1 6'],
    ['環境', 'M24 6C17 15 12 21 12 28a12 12 0 0 0 24 0C36 21 31 15 24 6M24 38V24M24 30l5-5M24 34l-5-5']
  ];
  function cover() {
    document.body.classList.add('gate');
    const who = el('div', { class: 'gate-who' }, svg('gate-mark', '0 0 61 60', ...MARK), el('div', {}, el('span', {}, '工業技術研究院'), el('b', {}, '生物機電與環境科技中心')));
    const row = el('ul', { class: 'gate-kinds' }, ...ICONS.map(([n, d]) => el('li', {}, svg('gate-ico', '0 0 48 48', [d]), n)));
    const arcs = svg('gate-arcs', '0 0 600 600', ['M600 60A540 540 0 0 0 60 600'], ['M600 180A420 420 0 0 0 180 600'], ['M600 300A300 300 0 0 0 300 600'], ['M600 420A180 180 0 0 0 420 600']);
    return { who, row, arcs, clear: () => document.body.classList.remove('gate') };
  }

  function form(info, store) {
    const page = cover();
    const input = el('input', { type: 'password', id: 'pw', autocomplete: 'current-password', autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'go', required: '' });
    const show = el('input', { type: 'checkbox' }), go = el('button', { class: 'btn main', type: 'submit' }, '開啟'), say = el('p', { class: 'say', role: 'status' });
    show.onchange = () => { input.type = show.checked ? 'text' : 'password'; };
    const f = el('form', { class: 'lock' }, el('label', { for: 'pw' }, '請輸入密碼'), input, el('label', { class: 'tick' }, show, '顯示密碼'), go, say);
    f.onsubmit = async ev => {
      ev.preventDefault();
      go.disabled = true;
      say.className = 'say';
      say.textContent = '檢查密碼中…';
      try {
        const master = await passwordToMaster(input.value.trim(), info);
        await start(await open(master), () => { try { sessionStorage.setItem(store, hex(master)); } catch (e) { /* 無痕模式可能不能存，下次重新輸入即可 */ } });
        page.clear();
      } catch (e) {
        go.disabled = false;
        say.className = 'say bad';
        say.textContent = e instanceof WrongKey ? '密碼不對，請再試一次。' : '打不開：' + e.message;
        input.select();
      }
    };
    app.replaceChildren(el('section', { class: 'gate-cover' }, el('div', { class: 'gate-face' }, page.who, el('h1', {}, document.title), page.row, page.arcs), f));
    input.focus();
  }

  (async () => {
    if (!S) return stop('這個網址不能解密', '請用 https 開頭的網址，或換新版的瀏覽器。');
    try {
      const r = await fetch(new URL('key.json', HOME).href, { cache: 'no-cache' });
      if (!r.ok) throw new Error('讀不到設定檔（' + r.status + '）');
      const info = await r.json(), store = 'vault-' + info.salt;                 // 遊戲入口頁和展示頁共用，不用輸入兩次
      let kept = null;
      try { kept = sessionStorage.getItem(store); } catch (e) { /* 同上 */ }
      if (kept) {
        try { return await start(await open(Uint8Array.from(kept.match(/../g), x => parseInt(x, 16)))); }
        catch (e) { if (!(e instanceof WrongKey)) throw e; }
      }
      form(info, store);
    } catch (e) { stop('載入失敗', e.message); }
  })();
})();
