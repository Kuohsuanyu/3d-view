/* 密碼頁與解密。所有內容都已加密，密碼只在這台裝置上使用，不會送出去。
   格式見 docs/web-password.md */
'use strict';
(() => {
  const app = document.getElementById('app'), S = window.crypto && crypto.subtle, enc = new TextEncoder();
  const HMAC = { name: 'HMAC', hash: 'SHA-256' };
  const hex = u => [...u].map(b => b.toString(16).padStart(2, '0')).join('');
  const bytes = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const el = (tag, attrs, ...kids) => { const e = document.createElement(tag); Object.entries(attrs || {}).forEach(([k, v]) => e.setAttribute(k, v)); e.append(...kids); return e; };
  class WrongKey extends Error {}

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

    async function read(url, onProgress) {
      const path = rel(url), id = hex(new Uint8Array(await S.sign('HMAC', nam, enc.encode(path))).subarray(0, 16));
      const r = await fetch('d/' + id + '.bin', { cache: 'no-cache' });
      if (r.status === 404) throw new WrongKey('找不到檔案');
      if (!r.ok) throw new Error('下載失敗（' + r.status + '）');
      const total = +r.headers.get('Content-Length') || 0;
      let u;
      if (!r.body || !total || !onProgress) u = new Uint8Array(await r.arrayBuffer());
      else {
        const parts = [], rd = r.body.getReader();
        let at = 0, last = 0;
        for (;;) {
          const { done, value } = await rd.read();
          if (done) break;
          parts.push(value);
          at += value.length;
          if (at - last > total / 50) { last = at; onProgress(Math.min(1, at / total)); }
        }
        u = new Uint8Array(await new Blob(parts).arrayBuffer());
      }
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
      url,                                                     // 用完要自己 revokeObjectURL
      picture: p => { if (!pictures.has(p)) pictures.set(p, url(p)); return pictures.get(p); }
    };
  }

  const script = src => new Promise((ok, no) => { const s = el('script', { src }); s.onload = ok; s.onerror = () => no(new Error('網頁沒有載入完整，請重新整理')); document.body.append(s); });

  async function start(vault) {
    await vault.json('catalog.json');                          // 密碼不對時，這裡就會失敗
    window.IvwVault = vault;
    await script('web/viewer.js');
    await script('web/app.js');
  }

  const stop = (title, text) => app.replaceChildren(el('div', { class: 'stop' }, el('h1', {}, title), el('p', {}, text)));

  function form(info, store) {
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
        try { sessionStorage.setItem(store, hex(master)); } catch (e) { /* 無痕模式可能不能存，下次重新輸入即可 */ }
      } catch (e) {
        go.disabled = false;
        say.className = 'say bad';
        say.textContent = e instanceof WrongKey ? '密碼不對，請再試一次。' : '打不開：' + e.message;
        input.select();
      }
    };
    app.replaceChildren(f);
    input.focus();
  }

  (async () => {
    if (!S) return stop('這個網址不能解密', '請用 https 開頭的網址，或換新版的瀏覽器。');
    try {
      const r = await fetch('key.json', { cache: 'no-cache' });
      if (!r.ok) throw new Error('讀不到設定檔（' + r.status + '）');
      const info = await r.json(), store = 'vault-' + location.pathname + info.salt;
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
