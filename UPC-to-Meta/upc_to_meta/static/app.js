'use strict';
/* UPC to Meta web app. No framework, no build step. All server data is inserted with textContent. */
const $ = (s, r = document) => r.querySelector(s);
const h = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'value') e.value = v;
    else if (v === true) e.setAttribute(k, '');
    else e.setAttribute(k, v);
  }
  for (const c of kids.flat()) { if (c == null || c === false) continue; e.append(c.nodeType ? c : document.createTextNode(String(c))); }
  return e;
};
const S = { config: {}, stats: {}, scans: [], counts: {}, seen: {}, muted: false, timer: null, view: '' };
try { S.muted = localStorage.getItem('muted') === '1'; } catch (e) {}

/* ---------- API + feedback ---------- */
async function api(path, { method = 'GET', body, raw } = {}) {
  const opt = { method, headers: {}, credentials: 'same-origin' };
  if (body !== undefined) { opt.headers['Content-Type'] = raw ? 'text/csv' : 'application/json'; opt.body = raw ? body : JSON.stringify(body); }
  else if (method !== 'GET') opt.headers['Content-Type'] = 'application/json';
  let r;
  try { r = await fetch(path, opt); } catch (e) { throw new Error('Cannot reach the server. Is it still running?'); }
  const data = (r.headers.get('content-type') || '').includes('json') ? await r.json() : null;
  if (r.status === 401 && path !== '/api/login') { showLogin(); throw new Error('Sign in required'); }
  if (!r.ok) throw new Error((data && data.error) || 'Request failed (' + r.status + ')');
  return data;
}
function toast(msg, kind = '') {
  const t = h('div', { class: 'toast ' + kind }, msg);
  $('#toasts').append(t);
  setTimeout(() => t.remove(), kind === 'bad' ? 8000 : 4000);
}
const guard = fn => async (...a) => { try { return await fn(...a); } catch (e) { toast(e.message, 'bad'); } };

let actx;
function beep(kind) {
  if (S.muted) return;
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    const seq = { tick: [[1200, .03]], ok: [[880, .09], [1320, .09]], review: [[520, .09], [520, .09]], fail: [[180, .35]], dup: [[660, .08], [440, .14]] }[kind] || [];
    let t = actx.currentTime;
    for (const [f, d] of seq) {
      const o = actx.createOscillator(), g = actx.createGain();
      o.frequency.value = f; g.gain.value = .12; o.connect(g); g.connect(actx.destination);
      o.start(t); o.stop(t + d); t += d + .04;
    }
  } catch (e) {}
}
function ask(message, okLabel = 'OK', danger = false) {
  return new Promise(res => {
    const d = $('#dlg');
    d.replaceChildren(h('p', {}, message), h('div', { class: 'row sp' },
      h('button', { onclick: () => { d.close(); res(false); } }, 'Cancel'),
      h('button', { class: danger ? 'danger' : 'primary', onclick: () => { d.close(); res(true); } }, okLabel)));
    d.onclose = () => res(false);
    d.showModal();
  });
}
function checkDigitOk(c) {
  if (![8, 12, 13].includes(c.length)) return true;
  const d = c.split('').map(Number), chk = d.pop();
  let sum = 0, w = 3;
  for (let i = d.length - 1; i >= 0; i--, w = 4 - w) sum += d[i] * w;
  return (10 - sum % 10) % 10 === chk;
}
const poster = (url, cls = '') => url ? h('img', { src: url, alt: '', loading: 'lazy', class: cls }) : h('div', { class: 'ph ' + cls });
const label = d => d.title + (d.year ? ' (' + d.year + ')' : '');

/* ---------- auth + boot ---------- */
function showLogin() { $('#app').hidden = true; $('#login').hidden = false; $('#pw').focus(); clearTimeout(S.timer); }
$('#loginform').addEventListener('submit', async e => {
  e.preventDefault();
  try { await api('/api/login', { method: 'POST', body: { password: $('#pw').value } }); $('#pw').value = ''; $('#loginerr').textContent = ''; boot(); }
  catch (err) { $('#loginerr').textContent = err.message; }
});
async function boot() {
  const st = await api('/api/state');
  if (st.auth_required && !st.authenticated) return showLogin();
  $('#login').hidden = true; $('#app').hidden = false;
  S.config = st.config; S.stats = st.stats; S.counts = st.scans; $('#ver').textContent = 'v' + st.version; setupCoffee(st.donate || []);
  updateBadge(); route(); poll();
}
function updateBadge() {
  const n = (S.counts.review || 0) + (S.counts.failed || 0);
  const b = $('#badge'); b.textContent = n; b.hidden = !n;
}

/* ---------- Buy me a coffee ---------- */
function setupCoffee(list) {
  const b = $('#coffee'); b.hidden = !list.length;
  b.onclick = () => {
    const d = $('#dlg');
    d.replaceChildren(h('h2', {}, 'Buy me a coffee'),
      h('p', { class: 'muted' }, 'UPC to Meta is free. If it saved you a weekend of typing, a tip is appreciated and never expected. These addresses are permanent and also listed in the project README, so you can check them before sending.'),
      ...list.map(a => { const code = h('code', {}, a.address), btn = h('button', { class: 'sm', onclick: async () => { try { await navigator.clipboard.writeText(a.address); toast(a.symbol + ' address copied', 'ok'); } catch (e) { const r = document.createRange(); r.selectNodeContents(code); getSelection().removeAllRanges(); getSelection().addRange(r); toast('Press Ctrl+C to copy', ''); } } }, 'Copy');
        return h('div', { class: 'addr' }, h('b', {}, a.coin + (a.symbol ? ' (' + a.symbol + ')' : '')), code, btn); }),
      h('p', { class: 'small muted' }, 'Send only the matching coin or network to each address. Crypto transfers cannot be reversed.'),
      h('div', { class: 'row sp' }, h('span'), h('button', { class: 'primary', onclick: () => d.close() }, 'Close')));
    d.onclose = null; d.showModal();
  };
}

/* ---------- polling: keeps the feed and the Review badge live ---------- */
async function poll(now) {
  clearTimeout(S.timer);
  try {
    const d = await api('/api/scans?limit=40');
    const first = !Object.keys(S.seen).length;
    for (const s of d.scans) {
      const prev = S.seen[s.id];
      if (prev !== s.status && !first && ['saved', 'review', 'failed'].includes(s.status)) beep({ saved: 'ok', review: 'review', failed: 'fail' }[s.status]);
      S.seen[s.id] = s.status;
    }
    S.scans = d.scans; S.counts = d.counts; S.stats = d.stats;
    updateBadge();
    if (S.view === 'scan') renderFeed();
  } catch (e) { /* offline or signed out: try again later */ }
  const busy = S.scans.some(s => s.status === 'queued' || s.status === 'working');
  S.timer = setTimeout(poll, busy ? 1000 : 4000);
}

/* ---------- router ---------- */
const VIEWS = { scan: viewScan, review: viewReview, library: viewLibrary, settings: viewSettings };
function route() {
  const name = (location.hash || '#scan').slice(1);
  S.view = VIEWS[name] ? name : 'scan';
  document.querySelectorAll('#nav a').forEach(a => a.classList.toggle('on', a.dataset.view === S.view));
  $('#view').replaceChildren();
  VIEWS[S.view]();
}
window.addEventListener('hashchange', route);

/* ---------- SCAN ---------- */
function viewScan() {
  const input = h('input', { id: 'upc', inputmode: 'numeric', autocomplete: 'off', placeholder: 'Scan or type a UPC, then press Enter', autofocus: true });
  const kind = h('select', { id: 'kind', 'aria-label': 'Type' }, h('option', { value: 'movie' }, 'Movie'), h('option', { value: 'tv' }, 'TV show'));
  try { kind.value = localStorage.getItem('kind') || 'movie'; } catch (e) {}
  const mute = h('button', { type: 'button', onclick: () => { S.muted = !S.muted; try { localStorage.setItem('muted', S.muted ? '1' : '0'); } catch (e) {} mute.textContent = S.muted ? 'Sound off' : 'Sound on'; } }, S.muted ? 'Sound off' : 'Sound on');
  const msg = h('p', { class: 'msg', id: 'scanmsg', role: 'status' });
  const form = h('form', { class: 'scanbar', onsubmit: guard(async e => {
    e.preventDefault();
    const upc = input.value.replace(/\D/g, '');
    input.value = '';
    if (!upc) return;
    try { localStorage.setItem('kind', kind.value); } catch (e2) {}
    if (upc.length < 8 || !checkDigitOk(upc)) { beep('fail'); msg.className = 'msg bad'; msg.textContent = upc + ': that barcode did not read correctly. Scan it again.'; input.focus(); return; }
    beep('tick'); msg.textContent = '';
    try {
      const s = await api('/api/scan', { method: 'POST', body: { upc, kind: kind.value } });
      if (s.status === 'duplicate') { beep('dup'); msg.className = 'msg bad'; msg.textContent = s.message; }
    } catch (err) { beep('fail'); msg.className = 'msg bad'; msg.textContent = err.message; }
    poll(); input.focus();
  }) }, input, kind, h('button', { class: 'primary', type: 'submit' }, 'Add'), mute);
  $('#view').append(
    h('div', { class: 'card' }, form, msg,
      h('p', { class: 'muted small' }, 'Keep this page open and scan disc after disc. Sure matches save themselves; anything uncertain waits in Review.')),
    h('div', { class: 'card' }, h('div', { class: 'tally', id: 'tally' }), h('ul', { class: 'feed', id: 'feed' })));
  renderFeed(); input.focus();
}
function renderFeed() {
  const feed = $('#feed'); if (!feed) return;
  const c = S.counts, s = S.stats;
  $('#tally').replaceChildren(
    h('span', {}, h('b', {}, s.total || 0), ' in library'),
    h('span', {}, h('b', {}, (c.queued || 0) + (c.working || 0)), ' in progress'),
    h('span', {}, h('b', {}, (c.review || 0) + (c.failed || 0)), ' need review'));
  feed.replaceChildren(...(S.scans.length ? S.scans.map(sc => h('li', {},
    h('span', { class: 'chip ' + sc.status }, { saved: 'Saved', queued: 'Queued', working: 'Working', review: 'Review', failed: 'Failed', duplicate: 'Duplicate' }[sc.status] || sc.status),
    h('span', { class: 'mono small' }, sc.upc),
    h('div', { class: 'title' }, sc.raw_title ? h('div', { class: 'small muted' }, sc.raw_title) : null, h('div', {}, sc.message)),
    ['review', 'failed'].includes(sc.status) ? h('a', { href: '#review' }, 'Review') : h('span'))
  ) : [h('li', {}, h('span'), h('span'), h('span', { class: 'muted' }, 'Nothing scanned yet.'), h('span'))]));
}
// Barcode scanners type digits: pull focus back to the box even if you clicked elsewhere.
document.addEventListener('keydown', e => {
  if (S.view !== 'scan' || e.ctrlKey || e.metaKey || e.altKey || !/^\d$/.test(e.key)) return;
  const a = document.activeElement, i = $('#upc');
  if (i && a !== i && !['INPUT', 'TEXTAREA', 'SELECT'].includes(a.tagName) && !$('#dlg').open) i.focus();
});

/* ---------- REVIEW ---------- */
async function viewReview() {
  const box = h('div'); $('#view').append(h('h2', {}, 'Needs your eyes'), box);
  const load = guard(async () => {
    const d = await api('/api/scans?status=review,failed&limit=100');
    S.counts = d.counts; updateBadge();
    box.replaceChildren(...(d.scans.length ? d.scans.map(reviewCard) : [h('div', { class: 'card muted' }, 'Nothing to review. Everything scanned has been matched.')]));
  });
  S.reload = load; load();
}
function reviewCard(sc) {
  const cands = h('div', { class: 'cands' });
  const confirm = guard(async (body) => { await api('/api/scans/' + sc.id + '/confirm', { method: 'POST', body: Object.assign({ kind: kindSel.value }, body) }); beep('ok'); toast('Saved', 'ok'); S.reload(); });
  const fill = list => cands.replaceChildren(...list.map(c => h('button', { class: 'cand', onclick: () => confirm({ tmdb_id: c.id }) },
    poster(c.poster_url), h('span', { class: 't' }, label(c)), h('span', { class: 'small muted' }, (c.overview || '').slice(0, 90)))));
  const kindSel = h('select', {}, h('option', { value: 'movie' }, 'Movie'), h('option', { value: 'tv' }, 'TV show'));
  kindSel.value = sc.kind;
  fill(sc.candidates || []);
  const q = h('input', { class: 'grow', value: sc.raw_title ? sc.raw_title.replace(/\s*[\(\[].*$/, '') : '', placeholder: 'Search TMDB by title' });
  const doSearch = guard(async () => {
    const d = await api('/api/search?kind=' + kindSel.value + '&query=' + encodeURIComponent(q.value));
    fill(d.results); if (!d.results.length) toast('No matches. Try fewer words.', 'bad');
  });
  const title = h('input', { class: 'grow', placeholder: 'Title' }), year = h('input', { placeholder: 'Year', size: 5 });
  return h('div', { class: 'card' },
    h('div', { class: 'row sp' }, h('div', {}, h('span', { class: 'chip ' + sc.status }, sc.status === 'failed' ? 'Failed' : 'Review'), ' ',
      h('span', { class: 'mono' }, sc.upc)), h('div', { class: 'row' },
      h('button', { class: 'sm', onclick: guard(async () => { await api('/api/scans/' + sc.id + '/retry', { method: 'POST' }); toast('Queued again'); S.reload(); }) }, 'Retry lookup'),
      h('button', { class: 'sm danger', onclick: guard(async () => { await api('/api/scans/' + sc.id + '/dismiss', { method: 'POST' }); S.reload(); }) }, 'Dismiss'))),
    sc.raw_title ? h('p', {}, h('span', { class: 'muted' }, 'Retail title: '), sc.raw_title) : null,
    h('p', { class: 'muted small' }, sc.message),
    cands,
    h('div', { class: 'row' }, kindSel, q, h('button', { onclick: doSearch }, 'Search')),
    h('div', { class: 'row', style: null }, h('span', { class: 'muted small' }, 'Not on TMDB?'), title, year,
      h('button', { onclick: () => confirm({ manual: { title: title.value, year: year.value } }) }, 'Save as typed')));
}

/* ---------- LIBRARY ---------- */
const L = { q: '', kind: '', flag: '', sort: 'created_at', order: 'desc', page: 1, sel: new Set(), data: null };
function viewLibrary() {
  const search = h('input', { class: 'grow', type: 'search', placeholder: 'Search title, UPC, cast, plot…', value: L.q });
  let t; search.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { L.q = search.value; L.page = 1; load(); }, 250); });
  const sel = (key, opts) => { const s = h('select', {}, opts.map(([v, n]) => h('option', { value: v }, n))); s.value = L[key]; s.onchange = () => { L[key] = s.value; L.page = 1; load(); }; return s; };
  const bulk = h('div', { class: 'bulk', hidden: true });
  const table = h('div', { class: 'tablewrap' }), pager = h('div', { class: 'pager' }), info = h('span', { class: 'muted small' });
  const tools = h('div', { class: 'tools' }, search,
    sel('kind', [['', 'All types'], ['movie', 'Movies'], ['tv', 'TV']]),
    sel('flag', [['', 'Everything'], ['not_exported', 'Not exported yet'], ['exported', 'Exported'], ['not_in_jellyfin', 'Not in Jellyfin'], ['in_jellyfin', 'In Jellyfin'], ['no_match', 'No TMDB match']]),
    sel('sort', [['created_at', 'Newest'], ['title', 'Title'], ['year', 'Year'], ['runtime', 'Runtime']]));
  const actions = h('div', { class: 'tools' },
    h('button', { class: 'primary', onclick: guard(async () => {
      if (!await ask('Create folders, NFO files and posters for every disc not exported yet?', 'Export')) return;
      const r = await api('/api/export-all', { method: 'POST' });
      toast('Exported ' + r.exported + (r.failed_count ? ', ' + r.failed_count + ' failed: ' + r.failed[0].error : ''), r.failed_count ? 'bad' : 'ok'); load();
    }) }, 'Export new to Jellyfin folders'),
    h('button', { onclick: guard(async () => { const r = await api('/api/jellyfin/sync', { method: 'POST' }); toast('Jellyfin has ' + r.matched + ' of your discs already.', 'ok'); load(); }) }, 'Check Jellyfin'),
    h('a', { href: '/api/export.csv', download: '' }, h('button', { type: 'button' }, 'Download CSV')),
    importButton(load), h('button', { onclick: () => editDisc(null, load) }, 'Add by hand'), info);
  $('#view').append(h('div', { class: 'card' }, tools, actions, bulk, table, pager));

  async function load() {
    L.data = await guard(() => api('/api/discs?' + new URLSearchParams({ q: L.q, kind: L.kind, flag: L.flag, sort: L.sort, order: L.sort === 'title' ? 'asc' : 'desc', page: L.page, per: 50 })))();
    if (!L.data) return;
    const d = L.data;
    info.textContent = d.total + ' disc' + (d.total === 1 ? '' : 's') + ' shown · ' + d.stats.exported + ' exported · ' + d.stats.in_jellyfin + ' in Jellyfin';
    const allBox = h('input', { type: 'checkbox', 'aria-label': 'Select all', onchange: e => { d.discs.forEach(x => e.target.checked ? L.sel.add(x.id) : L.sel.delete(x.id)); load(); } });
    allBox.checked = d.discs.length > 0 && d.discs.every(x => L.sel.has(x.id));
    table.replaceChildren(h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, allBox), h('th'), h('th', {}, 'Title'), h('th', {}, 'UPC'), h('th', {}, 'Details'), h('th', {}, 'Status'), h('th'))),
      h('tbody', {}, d.discs.length ? d.discs.map(row) : [h('tr', {}, h('td', { colspan: 7, class: 'muted' }, 'No discs match.'))])));
    const pages = Math.max(1, Math.ceil(d.total / d.per));
    pager.replaceChildren(h('button', { disabled: d.page <= 1, onclick: () => { L.page--; load(); } }, 'Previous'), 'Page ' + d.page + ' of ' + pages,
      h('button', { disabled: d.page >= pages, onclick: () => { L.page++; load(); } }, 'Next'));
    bulk.hidden = !L.sel.size;
    bulk.replaceChildren(h('div', { class: 'row' }, h('b', {}, L.sel.size + ' selected'),
      h('button', { onclick: guard(async () => { const r = await api('/api/discs/bulk', { method: 'POST', body: { action: 'export', ids: [...L.sel] } }); toast('Exported ' + r.exported + (r.failed_count ? '. ' + r.failed[0].error : ''), r.failed_count ? 'bad' : 'ok'); load(); }) }, 'Export selected'),
      h('button', { class: 'danger', onclick: guard(async () => { if (!await ask('Delete ' + L.sel.size + ' disc(s) from your library? Files already exported are not touched.', 'Delete', true)) return; await api('/api/discs/bulk', { method: 'POST', body: { action: 'delete', ids: [...L.sel] } }); L.sel.clear(); load(); }) }, 'Delete selected'),
      h('button', { onclick: () => { L.sel.clear(); load(); } }, 'Clear')));
  }
  function row(x) {
    const cb = h('input', { type: 'checkbox', 'aria-label': 'Select ' + x.title, onchange: e => { e.target.checked ? L.sel.add(x.id) : L.sel.delete(x.id); load(); } });
    cb.checked = L.sel.has(x.id);
    return h('tr', {}, h('td', {}, cb), h('td', { class: 'thumb' }, poster(x.poster_url)),
      h('td', {}, h('div', {}, label(x), x.kind === 'tv' ? ' ' : '', x.kind === 'tv' ? h('span', { class: 'chip neutral' }, 'TV') : null), h('div', { class: 'small muted mono' }, x.folder)),
      h('td', { class: 'mono small' }, x.upc || '—'),
      h('td', { class: 'small' }, [x.genres, x.runtime, x.rating].filter(Boolean).join(' · ')),
      h('td', {}, x.exported_at ? h('span', { class: 'chip ok' }, 'Exported') : h('span', { class: 'chip neutral' }, 'Not exported'), ' ',
        x.in_jellyfin ? h('span', { class: 'chip ok' }, 'In Jellyfin') : null, ' ', !x.tmdb_id ? h('span', { class: 'chip review' }, 'No match') : null),
      h('td', { class: 'acts' }, h('button', { class: 'sm', onclick: () => editDisc(x, load) }, 'Edit'), ' ',
        h('button', { class: 'sm', onclick: guard(async () => { const r = await api('/api/discs/' + x.id + '/export', { method: 'POST' }); toast('Wrote ' + r.path, 'ok'); load(); }) }, 'Export')));
  }
  load();
}
function importButton(done) {
  const f = h('input', { type: 'file', accept: '.csv,text/csv', hidden: true });
  f.onchange = guard(async () => {
    if (!f.files[0]) return;
    const r = await api('/api/import', { method: 'POST', body: await f.files[0].text(), raw: true });
    toast('Imported ' + r.added + ' new, updated ' + r.updated + (r.errors.length ? '. ' + r.errors[0] : ''), r.errors.length ? 'bad' : 'ok');
    f.value = ''; done();
  });
  return h('span', {}, f, h('button', { type: 'button', onclick: () => f.click() }, 'Import CSV'));
}
function editDisc(x, done) {
  const d = $('#dlg'), isNew = !x; x = x || { kind: 'movie' };
  const f = {};
  const field = (key, text, cls = '', tag = 'input') => { f[key] = h(tag, { value: x[key] == null ? '' : x[key], rows: tag === 'textarea' ? 4 : null }); if (tag === 'textarea') f[key].value = x[key] || ''; return h('div', { class: cls }, h('label', {}, text), f[key]); };
  f.kind = h('select', {}, h('option', { value: 'movie' }, 'Movie'), h('option', { value: 'tv' }, 'TV show')); f.kind.value = x.kind;
  const res = h('div', { class: 'cands' });
  const q = h('input', { class: 'grow', placeholder: 'Wrong match? Search TMDB', value: x.title || '' });
  const err = h('p', { class: 'msg bad', role: 'alert' });
  d.replaceChildren(h('h2', {}, isNew ? 'Add a disc' : 'Edit disc'),
    h('div', { class: 'grid2' }, field('title', 'Title', 'full'), field('year', 'Year'), h('div', {}, h('label', {}, 'Type'), f.kind),
      field('upc', 'UPC'), field('runtime', 'Runtime'), field('genres', 'Genres'), field('rating', 'Rating'), field('director', 'Director / Creator'), field('cast_names', 'Cast'),
      field('plot', 'Plot', 'full', 'textarea'), field('notes', 'Notes', 'full')),
    isNew ? null : h('div', {}, h('label', {}, 'Re-match to a different TMDB title'), h('div', { class: 'row' }, q, h('button', { onclick: guard(async () => { const r = await api('/api/search?kind=' + x.kind + '&query=' + encodeURIComponent(q.value)); res.replaceChildren(...r.results.map(c => h('button', { class: 'cand', onclick: guard(async () => { await api('/api/discs/' + x.id + '/rematch', { method: 'POST', body: { tmdb_id: c.id } }); d.close(); toast('Re-matched', 'ok'); done(); }) }, poster(c.poster_url), h('span', { class: 't' }, label(c))))); }) }, 'Search')), res),
    err,
    h('div', { class: 'row sp', style: null }, h('div', {}, isNew ? null : h('button', { class: 'danger', onclick: guard(async () => { if (!await ask('Delete this disc from your library?', 'Delete', true)) return; await api('/api/discs/' + x.id, { method: 'DELETE' }); done(); }) }, 'Delete')),
      h('div', { class: 'row' }, h('button', { onclick: () => d.close() }, 'Cancel'), h('button', { class: 'primary', onclick: async () => {
        const body = {}; for (const k of Object.keys(f)) body[k] = f[k].value;
        try { await api(isNew ? '/api/discs' : '/api/discs/' + x.id, { method: isNew ? 'POST' : 'PUT', body }); d.close(); done(); } catch (e) { err.textContent = e.message; }
      } }, 'Save'))));
  d.onclose = null; d.showModal();
}

/* ---------- SETTINGS ---------- */
async function viewSettings() {
  S.config = await api('/api/config'); const c = S.config;
  const save = guard(async (changes, okMsg = 'Saved') => { S.config = await api('/api/config', { method: 'PUT', body: changes }); toast(okMsg, 'ok'); viewSettingsRerender(); });
  const secret = (key, labelText, help) => {
    const i = h('input', { type: 'password', class: 'grow', autocomplete: 'off', placeholder: c[key + '_set'] ? c[key + '_hint'] + ' (saved, leave blank to keep)' : 'Not set', disabled: c[key + '_env'] });
    return { el: h('div', {}, h('label', {}, labelText), h('div', { class: 'row' }, i, c[key + '_set'] && !c[key + '_env'] ? h('button', { class: 'sm danger', onclick: () => save({ clear: [key] }, 'Removed') }, 'Remove') : null),
      help ? h('p', { class: 'muted small' }, help) : null, c[key + '_env'] ? h('p', { class: 'muted small' }, 'Set by an environment variable.') : null), input: i, key };
  };
  const text = (key, labelText, ph) => ({ input: h('input', { value: c[key] || '', placeholder: ph || '', disabled: c[key + '_env'] }), key, labelText });
  const testBtn = (target, out) => h('button', { onclick: guard(async () => { out.textContent = 'Testing…'; out.className = 'msg'; const r = await api('/api/config/test', { method: 'POST', body: { target } }); out.textContent = r.message; out.className = 'msg ' + (r.ok ? 'ok' : 'bad'); }) }, 'Test');
  const section = (title, intro, items, testTarget, extra) => {
    const out = h('p', { class: 'msg', role: 'status' });
    return h('div', { class: 'card' }, h('h2', {}, title), intro ? h('p', { class: 'muted small' }, intro) : null,
      items.map(i => i.el || h('div', {}, h('label', {}, i.labelText), i.input)), extra,
      h('div', { class: 'row', style: null }, h('button', { class: 'primary', onclick: () => { const ch = {}; items.forEach(i => { if (i.input && !i.input.disabled) ch[i.key] = i.input.value; }); save(ch); } }, 'Save'), testTarget ? testBtn(testTarget, out) : null), out);
  };
  const tmdb = secret('tmdb_api_key', 'TMDB API key', 'Free at themoviedb.org/settings/api. Used to match titles and fill in year, plot and cast.');
  const upcKey = secret('upcitemdb_key', 'UPCitemdb key (optional)', 'The free tier allows 100 lookups a day and 6 a minute per network address, so scanning is paced to one disc every 10 seconds. A paid key raises the limits and scanning speeds up to one every 2 seconds.');
  const jfUrl = text('jellyfin_url', 'Jellyfin address', 'http://192.168.1.10:8096'), jfKey = secret('jellyfin_api_key', 'Jellyfin API key', 'Create one in Jellyfin: Dashboard, API Keys.');
  const movies = text('movies_dir', 'Movies folder', '/media/Movies'), tv = text('tv_dir', 'TV folder', '/media/TV');
  const auto = h('input', { type: 'checkbox' }); auto.checked = !!c.auto_save;
  const view = $('#view');
  function viewSettingsRerender() { viewSettings(); }
  const bk = h('div');
  const loadBk = guard(async () => {
    const d = await api('/api/backups');
    bk.replaceChildren(h('div', { class: 'row' }, h('button', { onclick: guard(async () => { await api('/api/backups', { method: 'POST' }); toast('Backup created', 'ok'); loadBk(); }) }, 'Back up now')),
      h('table', {}, h('tbody', {}, d.backups.length ? d.backups.map(b => h('tr', {}, h('td', { class: 'mono small' }, b.name), h('td', { class: 'small muted' }, (b.size / 1024).toFixed(0) + ' KB'),
        h('td', { class: 'acts' }, h('a', { href: '/api/backups/' + b.name, download: b.name }, 'Download'), ' ', h('button', { class: 'sm', onclick: guard(async () => { if (!await ask('Replace your whole library with this backup? A safety backup is made first.', 'Restore', true)) return; await api('/api/backups/restore', { method: 'POST', body: { name: b.name } }); toast('Restored', 'ok'); loadBk(); }) }, 'Restore')))) : [h('tr', {}, h('td', { class: 'muted' }, 'No backups yet.'))])));
  });
  const pwCur = h('input', { type: 'password', placeholder: 'Current password', autocomplete: 'current-password' }), pwNew = h('input', { type: 'password', placeholder: 'New password (8+ characters)', autocomplete: 'new-password' });
  view.replaceChildren(
    h('h2', {}, 'Settings'),
    section('Title matching', null, [tmdb, upcKey], 'tmdb', h('div', {}, h('label', {}, 'Saving'), h('label', { class: 'row' }, auto, ' Save sure matches automatically (uncheck to confirm every disc in Review)'))),
    section('Jellyfin', 'Optional. With the address and key, the app can flag discs Jellyfin already has.', [jfUrl, jfKey], 'jellyfin'),
    section('Library folders', 'Where exported folders go. These are the folders Jellyfin reads. The app only creates new folders and never overwrites media.', [movies, tv], 'folders'),
    h('div', { class: 'card' }, h('h2', {}, 'Backups'), h('p', { class: 'muted small' }, 'Your library is a single database file, backed up automatically every day and after every 25 changes. The newest 14 are kept.'), bk),
    h('div', { class: 'card' }, h('h2', {}, 'Password'), h('p', { class: 'muted small' }, c.password_set ? 'A password is set.' : 'No password. Set one before letting other devices on your network use this.'),
      h('div', { class: 'row' }, c.password_set ? pwCur : null, pwNew, h('button', { class: 'primary', onclick: guard(async () => { await api('/api/password', { method: 'POST', body: { current: pwCur.value, new: pwNew.value } }); toast('Password updated', 'ok'); viewSettings(); }) }, c.password_set ? 'Change' : 'Set password'),
        c.password_set ? h('button', { class: 'danger', onclick: guard(async () => { await api('/api/password', { method: 'POST', body: { current: pwCur.value, new: '' } }); toast('Password removed', 'ok'); viewSettings(); }) }, 'Remove') : null)),
    h('div', { class: 'card' }, h('h2', {}, 'About'), h('p', { class: 'muted small' }, 'Metadata and images come from TMDB. This product uses the TMDB API but is not endorsed or certified by TMDB.')));
  auto.addEventListener('change', () => save({ auto_save: auto.checked }));
  loadBk();
}

boot().catch(e => toast(e.message, 'bad'));
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
