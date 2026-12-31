/* 密碼頁與解密。所有內容都已加密，密碼只在這台裝置上使用，不會送出去。
   格式見 docs/web-password.md */
'use strict';
(() => {
  const app = document.getElementById('app'), S = window.crypto && crypto.subtle, enc = new TextEncoder();
  const HMAC = { name: 'HMAC', hash: 'SHA-256' };
  const hex = u => [...u].map(b => b.toString(16).padStart(2, '0')).join('');
  const bytes = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const el = (tag, attrs, ...kids) => { const e = document.createElement(tag); Object.entries(attrs || {}).forEach(([k, v]) => e.setAttribute(k, v)); e.append(...kids); return e; };
  const Q = '?v=862b4eed';                                                  // 產生網頁時換成版本，手機才不會混用新舊程式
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
    const base = new URL('.', location.href), pictures = new Map();
    const rel = u => decodeURIComponent(new URL(u, location.href).pathname.slice(base.pathname.length));

    async function read(url, onProgress, quit) {
      const path = rel(url), id = hex(new Uint8Array(await S.sign('HMAC', nam, enc.encode(path))).subarray(0, 16));
      const u = await pull('d/' + id + '.bin', onProgress, quit);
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
      json: async p => JSON.parse(new TextDecoder().decode(await read(p))),
      data: read,                                              // 解密後的內容（ArrayBuffer）
      url,                                                     // 用完要自己 revokeObjectURL
      picture: p => { if (!pictures.has(p)) pictures.set(p, url(p)); return pictures.get(p); }
    };
  }

  const script = src => new Promise((ok, no) => { const s = el('script', { src }); s.onload = ok; s.onerror = () => no(new Error('網頁沒有載入完整，請重新整理')); document.body.append(s); });

  async function start(vault) {
    await vault.json('catalog.json');                          // 密碼不對時，這裡就會失敗
    window.IvwVault = vault;
    await script('web/viewer.js' + Q);
    await script('web/sim.js' + Q);
    await script('web/app.js' + Q);
  }

  const stop = (title, text) => app.replaceChildren(el('div', { class: 'stop' }, el('h1', {}, title), el('p', {}, text)));

  /** 密碼頁慢慢換的畫面。這幾張沒有加密，只放模糊的小圖；密碼框先出來，圖再慢慢載。
      寬的螢幕鋪滿背景；直的螢幕（手機）改成密碼框上下各一張完整的圖，不裁切。要顯示哪一種由 style.css 決定 */
  function scenes() {
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches, N = 9, timers = new Set();
    const back = el('div', { class: 'scenes', 'aria-hidden': 'true' }), shots = [0, 1].map(() => el('div', { class: 'shot', 'aria-hidden': 'true' }));
    let n = Math.floor(Math.random() * N), gone = false;
    const later = (f, ms) => { const t = setTimeout(() => { timers.delete(t); if (!gone) f(); }, ms); timers.add(t); };
    const play = (box, every) => {
      const again = () => { if (!still) later(() => play(box, every), every); };
      if (!box.getClientRects().length) return later(() => play(box, every), 800);          // 這種螢幕用不到就不下載
      const im = new Image(), k = n;
      n = (n + 1) % N;
      im.onload = () => {
        if (gone) return;
        im.className = 'way' + k % 4;
        const old = [...box.children];
        box.append(im);
        requestAnimationFrame(() => requestAnimationFrame(() => im.classList.add('on')));
        later(() => old.forEach(o => o.remove()), 2400);
        again();
      };
      im.onerror = again;
      im.alt = '';
      im.src = 'web/bg/' + (k + 1) + '.jpg';
    };
    document.body.prepend(back);
    document.body.classList.add('gate');
    return {
      shots,
      play: () => { play(back, 5200); play(shots[0], 5600); later(() => play(shots[1], 5600), still ? 0 : 1200); },
      clear: () => { gone = true; timers.forEach(clearTimeout); document.body.classList.remove('gate'); back.remove(); shots.forEach(o => o.remove()); }
    };
  }

  function form(info, store) {
    const show3d = scenes();
    const input = el('input', { type: 'password', id: 'pw', autocomplete: 'current-password', autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'go', required: '' });
    const show = el('input', { type: 'checkbox' }), go = el('button', { class: 'btn main', type: 'submit' }, '開啟'), say = el('p', { class: 'say', role: 'status' });
    show.onchange = () => { input.type = show.checked ? 'text' : 'password'; };
    const f = el('form', { class: 'stop lock' }, el('h1', {}, '請輸入密碼'), el('label', { for: 'pw' }, '密碼'), input, el('label', { class: 'tick' }, show, '顯示密碼'), go, say);
    f.onsubmit = async ev => {
      ev.preventDefault();
      go.disabled = true;
      say.className = 'say';
      say.textContent = '檢查密碼中…';
      try {
        const master = await passwordToMaster(input.value.trim(), info);
        await start(await open(master));
        show3d.clear();
        try { sessionStorage.setItem(store, hex(master)); } catch (e) { /* 無痕模式可能不能存，下次重新輸入即可 */ }
      } catch (e) {
        go.disabled = false;
        say.className = 'say bad';
        say.textContent = e instanceof WrongKey ? '密碼不對，請再試一次。' : '打不開：' + e.message;
        input.select();
      }
    };
    app.replaceChildren(show3d.shots[0], f, show3d.shots[1]);
    show3d.play();
    input.focus();
  }

  (async () => {
    if (!S) return stop('這個網址不能解密', '請用 https 開頭的網址，或換新版的瀏覽器。');
    try {
      const r = await fetch('key.json', { cache: 'no-cache' });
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
