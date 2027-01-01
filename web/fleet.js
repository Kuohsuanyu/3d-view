/* 車隊架構頁。內容全部在 fleet/ 的三個檔：fleet.json（架構）、tests.csv（實測數據）、changes.csv（修改紀錄）。
   這個程式檔在展示網站是公開的，所以裡面不寫任何車名或場域名。 */
'use strict';
(() => {
  /** CSV 轉成物件；Excel 存的檔也讀得懂 */
  function table(text) {
    const R = [[]];
    let s = '', q = false;
    text = text.replace(/^\ufeff/, '');
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c !== '"') s += c; else if (text[i + 1] === '"') { s += c; i++; } else q = false; }
      else if (c === '"') q = true;
      else if (c === ',' || c === '\n') { R[R.length - 1].push(s.trim()); s = ''; if (c === '\n') R.push([]); }
      else if (c !== '\r') s += c;
    }
    if (s || R[R.length - 1].length) R[R.length - 1].push(s.trim());
    const head = R.shift();
    return R.filter(r => r.some(x => x)).map(r => Object.fromEntries(head.map((k, i) => [k, r[i] || ''])));
  }

  const KIND = { private: ['私人庫', '要登入 GitHub 才打得開'], public: ['公開庫', '誰都看得到'], site: ['網站', '點了就開'], none: ['還沒有庫', '只在電腦裡'] };
  const LAB = { '實測': 'real', '模擬': 'sim', '量測': 'scan' }, ORDER = ['實測', '量測', '模擬'];

  async function open(app, x, path) {
    const { picture } = x, h = (t, a, ...k) => x.h(t, a, ...k.flat(9)), dir = 'fleet/';
    const [F, tests, changes] = await Promise.all([x.json(dir + 'fleet.json'), x.text(dir + 'tests.csv').then(table), x.text(dir + 'changes.csv').then(table)]);
    if (x.gone()) return;
    const car = id => F.vehicles.find(v => v.id === id), named = n => F.vehicles.find(v => v.name === n);
    const go = v => '#/fleet/' + v.id;
    const users = m => F.vehicles.filter(v => F.layers.some(l => (v.layers[l.id] || []).some(p => (p.m || p) === m)));
    const part = p => { const m = typeof p === 'string' ? p : p.m, M = m && F.modules[m]; return { m, name: M ? M.name : p.t, what: M ? M.what : '', note: p.note || '', guess: p.guess, missing: p.missing }; };
    const out = u => /^https?:/.test(u) ? { href: u, target: '_blank', rel: 'noopener' } : { href: u };
    const title = (t, s) => h('h2', {}, t, s ? h('small', {}, s) : null);

    /** 修改紀錄和實測數據。v 有給就只列那一台 */
    function testList(v) {
      const T = tests.filter(t => !v || t['車輛'] === v.name);
      if (!T.length) return h('p', { class: 'fl-none' }, '還沒有數據。');
      const cols = ['日期', ...(v ? [] : ['車輛']), '測什麼', '條件', '結果', '備註'];
      return h('div', { class: 'fl-scroll' }, h('table', { class: 'fl-log' }, h('thead', {}, h('tr', {}, cols.map(c => h('th', { scope: 'col' }, c)))),
        h('tbody', {}, T.slice().reverse().sort((a, b) => ORDER.indexOf(a['類型']) - ORDER.indexOf(b['類型'])).map(t => h('tr', {}, cols.map(c => {
          const w = c === '車輛' && named(t[c]);
          return h('td', { 'data-h': c, class: t[c] ? null : 'no' }, c === '測什麼' ? [h('i', { class: 'fl-k ' + (LAB[t['類型']] || '') }, t['類型']), t[c]] : c === '結果' ? h('b', {}, t[c]) : w ? h('a', { href: go(w) }, t[c]) : t[c]);
        }))))));
    }
    function changeList(v) {
      const C = changes.filter(c => !v || c['車輛'] === v.name), done = C.filter(c => c['日期']).reverse(), next = C.filter(c => !c['日期']);
      if (!C.length) return h('p', { class: 'fl-none' }, '還沒有紀錄。');
      const row = c => { const w = named(c['車輛']); return h('li', {}, h('span', { class: 'd' }, c['日期'] || c['狀態']), h('div', {}, h('p', {}, v ? null : h('b', {}, w ? h('a', { href: go(w) }, c['車輛']) : c['車輛'], '　'), c['改了什麼'], h('small', {}, [c['部位'], c['日期'] && c['狀態']].filter(Boolean).join('，'))), c['為什麼'] ? h('p', { class: 'w' }, '原因：' + c['為什麼']) : null)); };
      return h('div', { class: 'fl-two' }, [['接下來要改的', next], ['改過的', done]].map(([t, L]) => h('div', {}, h('h3', {}, t), L.length ? h('ul', { class: 'fl-hist' }, L.map(row)) : h('p', { class: 'fl-none' }, '目前沒有。'))));
    }
    const write = k => h('p', { class: 'fl-how' }, '要加一筆：', h('a', out(F.edit[k]), '在 GitHub 打開這張表'), '（要登入），或直接把數據貼給 Claude。改完要重新上傳網頁，這裡才會更新。');

    // ---------- 單一台 ----------
    if (path) {
      const v = car(path);
      if (!v) { app.replaceChildren(h('div', { class: 'stop' }, h('h1', {}, '找不到這一台'), h('p', {}, h('a', { href: '#/fleet' }, '回車隊架構')))); return; }
      document.title = v.name;
      const box = l => {
        const P = (v.layers[l.id] || []).map(part);
        return h('section', { class: 'fl-box' + (P.length ? '' : ' empty'), 'data-l': l.id }, h('h3', {}, l.name, h('small', {}, l.ask)),
          P.length ? h('ul', {}, P.map(p => {
            const U = p.m ? users(p.m).filter(u => u !== v) : [];
            return h('li', { class: p.missing ? 'missing' : null }, h('b', {}, p.name), p.guess ? h('i', { class: 'fl-tag' }, '推測') : null, p.missing ? h('i', { class: 'fl-tag' }, '待補') : null,
              p.what || p.note ? h('p', {}, [p.what, p.note].filter(Boolean).join('。') + '。') : null,
              U.length ? h('p', { class: 'also' }, '也用在：', U.map((u, i) => [i ? '、' : '', h('a', { href: go(u) }, u.name)])) : null);
          })) : h('p', { class: 'fl-none' }, '資料待補'));
      };
      const L = id => F.layers.find(l => l.id === id), repos = F.repos.filter(r => r.use.includes(v.id));
      app.replaceChildren(h('div', { class: 'home fleet' },
        h('p', { class: 'fl-back' }, h('a', { href: '#/fleet' }, '← 車隊架構')),
        h('div', { class: 'fl-head' + (v.thumb ? ' pic' : '') },
          v.thumb ? picture(h('img', { alt: v.name, width: 480, height: 300 }), 'src', v.thumb) : null,
          h('div', {}, h('h1', {}, v.name), h('p', {}, h('i', { class: 'fl-state' }, v.state), v.job),
            h('dl', { class: 'fl-spec' }, v.specs.flatMap(([k, t]) => [h('dt', {}, k), h('dd', {}, t)])),
            v.links.length ? h('p', { class: 'fl-links' }, v.links.map(([t, u]) => h('a', { class: 'btn', ...out(u) }, t))) : null)),
        title('架構', '資料來源：' + v.source),
        h('div', { class: 'fl-flow' }, ['sense', 'where', 'plan', 'body'].map(k => box(L(k)))),
        h('div', { class: 'fl-base' }, ['power', 'remote'].map(k => box(L(k)))),
        title('還缺什麼'), h('ul', { class: 'fl-todo' }, v.todo.map(t => h('li', {}, t))),
        title('實測數據', '實測在前，模擬在後，最新的在上面'), testList(v), write('tests'),
        title('修改紀錄'), changeList(v), write('changes'),
        repos.length ? [title('相關的庫'), h('div', { class: 'fl-repos' }, repos.map(repoCard))] : null));
      scrollTo(0, 0);
      return;
    }

    // ---------- 總覽 ----------
    document.title = '車隊架構';
    function repoCard(r) {
      const K = KIND[r.kind], body = [h('span', { class: 'k ' + r.kind }, K[0]), h('b', {}, r.name), h('p', {}, r.what)];
      return r.url ? h('a', { class: 'fl-repo', ...out(r.url) }, body) : h('div', { class: 'fl-repo off' }, body);
    }
    const info = h('div', { class: 'fl-info', role: 'status' }), grid = h('div', { class: 'fl-grid', style: '--n:' + F.layers.length });
    let on = '';
    const pick = m => {
      on = on === m ? '' : m;
      grid.classList.toggle('dim', !!on);
      grid.querySelectorAll('[data-m]').forEach(b => b.setAttribute('aria-pressed', String(!!on && b.dataset.m === on)));
      if (!on) return info.replaceChildren(h('p', {}, '點有數字的零件，會亮出哪幾台車用同一個。改它之前，這幾台都要一起測。'));
      const M = F.modules[on], U = users(on);
      info.replaceChildren(h('p', {}, h('b', {}, M.name), '　' + M.what + '。'), h('p', {}, U.length + ' 台在用：', U.map((u, i) => [i ? '、' : '', h('a', { href: go(u) }, u.name)])));
    };
    const chip = p0 => {
      const p = part(p0), n = p.m ? users(p.m).length : 0, c = 'fl-chip' + (p.guess ? ' guess' : '') + (p.missing ? ' missing' : ''), tail = p.guess ? '（推測）' : p.missing ? '（待補）' : '';
      return n > 1 ? h('button', { type: 'button', class: c + ' share', 'data-m': p.m, 'aria-pressed': 'false', title: p.what, onclick: () => pick(p.m) }, p.name + tail, h('em', {}, n)) : h('span', { class: c, title: [p.what, p.note].filter(Boolean).join('。') }, p.name + tail);
    };
    grid.append(h('div', { class: 'hd' }, '車'), ...F.layers.map(l => h('div', { class: 'hd' }, l.name, h('small', {}, l.ask))));
    for (const g of F.groups) {
      const V = F.vehicles.filter(v => v.group === g);
      if (!V.length) continue;
      grid.append(h('h3', { class: 'gp' }, g));
      for (const v of V) grid.append(h('a', { class: 'who', href: go(v) }, v.thumb ? picture(h('img', { alt: '', loading: 'lazy', width: 96, height: 60 }), 'src', v.thumb) : null, h('b', {}, v.name), h('small', {}, v.state)),
        ...F.layers.map(l => h('div', { class: 'cell', 'data-h': l.name }, (v.layers[l.id] || []).length ? v.layers[l.id].map(chip) : h('span', { class: 'fl-gap' }, '待補'))));
    }
    const shared = Object.keys(F.modules).filter(m => users(m).length > 1);
    const jump = [['架構', 'fl-a'], ['資料庫', 'fl-b'], ['實測數據', 'fl-c'], ['修改紀錄', 'fl-d']];
    const sect = (id, ...k) => h('section', { id, tabindex: -1 }, k);
    const only = h('select', { 'aria-label': '只看哪一台', onchange: () => { const v = car(only.value); [...log.children].forEach(e => e.remove()); log.append(testList(v)); } }, h('option', { value: '' }, '全部車輛'), F.vehicles.filter(v => tests.some(t => t['車輛'] === v.name)).map(v => h('option', { value: v.id }, v.name))), log = h('div', {}, testList());
    app.replaceChildren(h('div', { class: 'home fleet' },
      h('h1', {}, '車隊架構'), h('p', { class: 'fl-lead' }, F.vehicles.length + ' 台車和設備，' + shared.length + ' 個零件是共用的。點車名看細節。更新：' + F.updated),
      h('nav', { class: 'fl-jump', 'aria-label': '這一頁的內容' }, jump.map(([t, id]) => h('button', { class: 'btn', type: 'button', onclick: () => { const e = document.getElementById(id); e.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); e.focus({ preventScroll: true }); } }, t))),
      sect('fl-a', title('哪台車用了什麼'), info, h('div', { class: 'fl-scroll' }, grid)),
      sect('fl-b', title('資料庫和網站'),
        h('ol', { class: 'fl-pipe' }, F.flow.map(s => h('li', {}, h('b', {}, s.name), h('p', {}, s.what)))),
        ['private', 'public', 'site', 'none'].map(k => { const R = F.repos.filter(r => r.kind === k); return R.length ? [h('h3', {}, KIND[k][0], h('small', {}, KIND[k][1])), h('div', { class: 'fl-repos' }, R.map(repoCard))] : null; })),
      sect('fl-c', title('實測數據', '實測在前，模擬在後，最新的在上面'), h('p', { class: 'fl-pick' }, only), log, write('tests')),
      sect('fl-d', title('修改紀錄'), changeList(), write('changes'))));
    on = 'x'; pick('x');
    scrollTo(0, 0);
  }
  window.IvwFleet = { open, table };
})();
