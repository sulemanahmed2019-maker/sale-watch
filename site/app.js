// Sale Watch dashboard. Plain JavaScript, no build step.
//
// Where the data comes from:
//   - on GitHub Pages or the local server: the data/ folder next to this page
//   - in the phone app or any other place: your GitHub repo (set in Settings)
// Changes (brands, starred items) are saved to your GitHub repo with your token,
// or straight to disk when you run the local server.

(() => {
  'use strict';

  // ---------- settings ----------
  const host = location.hostname;
  const isNative = !!window.Capacitor;
  const onPages = host.endsWith('.github.io');
  const isLocal = !isNative && location.protocol === 'http:' && (host === 'localhost' || host === '127.0.0.1');
  const owner = host.split('.')[0];
  const firstPath = location.pathname.split('/')[1];
  const pagesRepo = onPages ? `${owner}/${firstPath || `${owner}.github.io`}` : '';
  const defaults = window.SALEWATCH || {};
  const saved = JSON.parse(localStorage.getItem('salewatch.cfg') || '{}');
  const cfg = {
    repo: saved.repo || defaults.repo || pagesRepo,
    branch: saved.branch || defaults.branch || 'main',
    token: saved.token || '',
  };
  const sameSite = () => isLocal || (onPages && cfg.repo.toLowerCase() === pagesRepo.toLowerCase());
  const canEdit = () => isLocal || Boolean(cfg.token && cfg.repo);

  // ---------- small helpers ----------
  const view = document.getElementById('view');
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k in el && k !== 'list') el[k] = v;
      else el.setAttribute(k, v);
    }
    for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid);
    return el;
  }
  const money = (n) => `Rs ${Math.round(n).toLocaleString('en-PK')}`;
  const safeUrl = (u) => (typeof u === 'string' && /^https:\/\//i.test(u) ? u : '');
  const productUrl = (brand, handle) => `${brand.url.replace(/\/+$/, '')}/products/${encodeURIComponent(handle)}`;
  const fullImg = (entry, img) => (!img || /^https:/i.test(img) ? img : (entry?.imgBase || '') + img);
  const thumb = (src, w) => (safeUrl(src) ? `${src}${src.includes('?') ? '&' : '?'}width=${w}` : '');
  function ago(iso) {
    if (!iso) return 'never';
    const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
    if (min < 1) return 'just now';
    if (min < 60) return `${min} min ago`;
    if (min < 60 * 24) return `${Math.round(min / 60)} h ago`;
    return `${Math.round(min / 1440)} d ago`;
  }
  let toastTimer;
  function toast(msg) {
    const t = document.getElementById('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 4000);
  }

  // ---------- storage ----------
  const b64encode = (text) => {
    const bytes = new TextEncoder().encode(text);
    let bin = '';
    for (const b of bytes) bin += String.fromCharCode(b);
    return btoa(bin);
  };
  const b64decode = (b64) => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, '')), (c) => c.charCodeAt(0)));

  async function github(path, options = {}) {
    const res = await fetch(`https://api.github.com/repos/${cfg.repo}${path}`, {
      ...options,
      headers: {
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        ...(cfg.token ? { Authorization: `Bearer ${cfg.token}` } : {}),
        ...(options.headers || {}),
      },
    });
    if (!res.ok) {
      const hint = res.status === 401 ? 'the token is wrong or expired' : res.status === 403 || res.status === 404 ? 'the token cannot reach this repo' : `error ${res.status}`;
      throw new Error(`GitHub: ${hint}`);
    }
    return res;
  }
  const filePath = (name) => `/contents/site/data/${name}`;

  /** Reads one data file. Files you can edit are read fresh from GitHub when a token is set. */
  async function read(name, { fresh = false } = {}) {
    if (!isLocal && cfg.token && cfg.repo && (fresh || !sameSite())) {
      const res = await github(`${filePath(name)}?ref=${encodeURIComponent(cfg.branch)}`, { headers: { Accept: 'application/vnd.github.raw+json' }, cache: 'no-store' });
      return res.json();
    }
    let url;
    if (sameSite()) url = `data/${name}?t=${Date.now()}`;
    else if (cfg.repo) url = `https://raw.githubusercontent.com/${cfg.repo}/${encodeURIComponent(cfg.branch)}/site/data/${name}`;
    else throw new Error('setup');
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) throw new Error(`Could not load ${name} (${res.status})`);
    return res.json();
  }

  // Writes run one after another so two quick taps cannot overwrite each other.
  let queue = Promise.resolve();
  function write(name, value, message) {
    const job = queue.then(async () => {
      const text = JSON.stringify(value, null, 2) + '\n';
      if (isLocal) {
        const res = await fetch(`api/local/${name}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: text });
        if (!res.ok) throw new Error(`Could not save (${res.status})`);
        return;
      }
      if (!canEdit()) throw new Error('Add your GitHub token in Settings to make changes.');
      const meta = await (await github(`${filePath(name)}?ref=${encodeURIComponent(cfg.branch)}`, { cache: 'no-store' })).json();
      await github(filePath(name), { method: 'PUT', body: JSON.stringify({ message, content: b64encode(text), sha: meta.sha, branch: cfg.branch }) });
    });
    queue = job.catch(() => {});
    return job;
  }

  async function checkNow(onlyNew = false) {
    if (isLocal) {
      const res = await fetch(`api/local/check${onlyNew ? '?only-new=1' : ''}`, { method: 'POST' });
      if (!res.ok) throw new Error('The local check could not start.');
      return;
    }
    if (!canEdit()) throw new Error('Add your GitHub token in Settings first.');
    await github('/actions/workflows/check.yml/dispatches', { method: 'POST', body: JSON.stringify({ ref: cfg.branch }) });
  }

  // ---------- state ----------
  const data = { brands: [], watch: [], sales: { brands: {} }, tracked: { items: {} }, alerts: [] };
  const ui = { tab: 'sales', brand: 'all', minOff: 0, sort: 'off', q: '', shown: 60, error: '' };
  const watchKey = (brandId, handle) => `${brandId}/${handle}`;
  const isStarred = (brandId, handle) => data.watch.some((w) => w.brandId === brandId && w.handle === handle);

  async function load() {
    ui.error = '';
    try {
      const [brands, watch, sales, tracked, alerts] = await Promise.all([
        read('brands.json', { fresh: true }),
        read('watchlist.json', { fresh: true }),
        read('sales.json'),
        read('tracked.json'),
        read('alerts.json'),
      ]);
      data.brands = brands.brands || [];
      data.watch = watch.items || [];
      data.sales = { brands: {}, ...sales };
      data.tracked = { items: {}, ...tracked };
      data.alerts = alerts.alerts || [];
    } catch (err) {
      ui.error = err.message;
      if (err.message === 'setup') ui.tab = 'settings';
    }
    document.getElementById('updated').textContent = data.sales.updatedAt ? `Checked ${ago(data.sales.updatedAt)}` : '';
    render();
  }

  // ---------- actions ----------
  async function toggleStar(brandId, handle) {
    const before = data.watch;
    data.watch = isStarred(brandId, handle)
      ? data.watch.filter((w) => !(w.brandId === brandId && w.handle === handle))
      : [...data.watch, { brandId, handle }];
    render();
    try {
      await write('watchlist.json', { items: data.watch }, 'Update starred items');
    } catch (err) {
      data.watch = before;
      render();
      toast(err.message);
    }
  }

  const slug = (s) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  function cleanSite(input) {
    let text = input.trim();
    if (!text) return '';
    if (!/^https?:\/\//i.test(text)) text = `https://${text}`;
    try {
      const u = new URL(text);
      return u.protocol === 'https:' || u.protocol === 'http:' ? `https://${u.host}` : '';
    } catch {
      return '';
    }
  }

  async function addBrand(form) {
    const f = form.elements;
    const name = f.name.value.trim();
    const url = cleanSite(f.url.value);
    if (!name || !url) return toast('Enter a brand name and its website address.');
    let id = slug(name) || 'brand';
    while (data.brands.some((b) => b.id === id)) id += '-2';
    const brand = { id, name, url };
    const collection = f.collection.value.trim().replace(/^.*\/collections\//, '').replace(/[/?#].*$/, '');
    if (collection) brand.collection = collection;
    const feed = cleanSite(f.feedUrl.value);
    if (feed) brand.feedUrl = feed;
    const next = [...data.brands, brand];
    try {
      await write('brands.json', { brands: next }, `Add brand ${name}`);
      data.brands = next;
      render();
      toast(isLocal ? `${name} added. Checking it now…` : `${name} added. Its sales show after the next check (a few minutes).`);
      if (isLocal) checkNow(true).then(() => setTimeout(load, 20000)).catch(() => {});
    } catch (err) {
      toast(err.message);
    }
  }

  async function removeBrand(brand) {
    if (!confirm(`Stop watching ${brand.name}?`)) return;
    const next = data.brands.filter((b) => b.id !== brand.id);
    const nextWatch = data.watch.filter((w) => w.brandId !== brand.id);
    try {
      await write('brands.json', { brands: next }, `Remove brand ${brand.name}`);
      if (nextWatch.length !== data.watch.length) await write('watchlist.json', { items: nextWatch }, 'Update starred items');
      data.brands = next;
      data.watch = nextWatch;
      if (ui.brand === brand.id) ui.brand = 'all';
      render();
      toast(`${brand.name} removed.`);
    } catch (err) {
      toast(err.message);
    }
  }

  function trackByLink(input) {
    let u;
    try {
      u = new URL(input.value.trim());
    } catch {
      return toast('Paste the full link of a product page.');
    }
    const m = /\/products\/([^/?#]+)/.exec(u.pathname);
    const bare = (hostname) => hostname.replace(/^www\./, '');
    const brand = data.brands.find((b) => bare(new URL(b.url).hostname) === bare(u.hostname));
    if (!m || !brand) return toast('That link is not a product page of one of your brands.');
    const handle = decodeURIComponent(m[1]);
    if (isStarred(brand.id, handle)) return toast('Already starred.');
    input.value = '';
    toggleStar(brand.id, handle);
  }

  // ---------- views ----------
  function saleItems() {
    const out = [];
    for (const brand of data.brands) {
      if (ui.brand !== 'all' && ui.brand !== brand.id) continue;
      const entry = data.sales.brands[brand.id];
      for (const item of entry?.items || []) out.push({ brand, item, img: fullImg(entry, item.img) });
    }
    const q = ui.q.trim().toLowerCase();
    const list = out.filter(({ item }) => item.off >= ui.minOff && (!q || `${item.title} ${item.type}`.toLowerCase().includes(q)));
    if (ui.sort === 'off') list.sort((a, b) => b.item.off - a.item.off);
    if (ui.sort === 'low') list.sort((a, b) => a.item.price - b.item.price);
    if (ui.sort === 'high') list.sort((a, b) => b.item.price - a.item.price);
    return list;
  }

  function card({ brand, item, img: src }) {
    const starred = isStarred(brand.id, item.handle);
    const img = thumb(src, 360);
    return h('div', { class: 'item' },
      h('a', { href: productUrl(brand, item.handle), target: '_blank', rel: 'noopener' },
        img ? h('img', { class: 'pic', src: img, alt: '', loading: 'lazy' }) : h('div', { class: 'pic' }),
        h('div', { class: 'info' },
          h('div', { class: 'who' }, brand.name),
          h('div', { class: 'name' }, item.title),
          h('div', {}, h('span', { class: 'price' }, money(item.price)), h('span', { class: 'was' }, money(item.was))))),
      h('span', { class: 'off' }, `-${item.off}%`),
      h('button', { class: `star${starred ? ' on' : ''}`, title: starred ? 'Remove star' : 'Star: alert me when this price drops', 'aria-label': 'Star', onclick: () => toggleStar(brand.id, item.handle) }, starred ? '★' : '☆'));
  }

  function salesView() {
    const total = (id) => data.sales.brands[id]?.items?.length || 0;
    const all = data.brands.reduce((n, b) => n + total(b.id), 0);
    const chip = (id, label, count) => h('button', { class: `chip${ui.brand === id ? ' on' : ''}`, onclick: () => { ui.brand = id; ui.shown = 60; render(); } }, label, h('small', {}, String(count)));
    const list = saleItems();
    const search = h('input', { type: 'search', placeholder: 'Search items (shirt, jeans…)', value: ui.q });
    search.addEventListener('input', () => { ui.q = search.value; ui.shown = 60; drawGrid(); });
    const minOff = h('select', { onchange: (e) => { ui.minOff = Number(e.target.value); ui.shown = 60; render(); } },
      [0, 20, 30, 40, 50, 60, 70].map((v) => h('option', { value: String(v), selected: ui.minOff === v }, v ? `${v}% off or more` : 'Any discount')));
    const sort = h('select', { onchange: (e) => { ui.sort = e.target.value; render(); } },
      [['off', 'Biggest discount'], ['low', 'Lowest price'], ['high', 'Highest price']].map(([v, t]) => h('option', { value: v, selected: ui.sort === v }, t)));
    const holder = h('div');
    function drawGrid() {
      const items = saleItems();
      holder.replaceChildren(...[
        items.length
          ? h('div', { class: 'grid' }, items.slice(0, ui.shown).map(card))
          : h('div', { class: 'empty' }, all ? 'Nothing matches these filters.' : data.sales.updatedAt ? 'No brand has items on sale right now.' : 'No check has run yet. Run the checker, or wait for the first scheduled check.'),
        items.length > ui.shown ? h('button', { class: 'btn more', onclick: () => { ui.shown += 60; drawGrid(); } }, `Show more (${items.length - ui.shown} left)`) : null].filter(Boolean));
    }
    drawGrid();
    return [
      h('div', { class: 'chips' }, chip('all', 'All brands', all), data.brands.filter((b) => total(b.id)).map((b) => chip(b.id, b.name, total(b.id)))),
      h('div', { class: 'filters' }, search, minOff, sort),
      h('p', { class: 'muted' }, `${list.length} items on sale`),
      holder,
    ];
  }

  function starredView() {
    const link = h('input', { type: 'url', placeholder: 'https://brand-site/products/…' });
    const rows = data.watch.map((w) => {
      const brand = data.brands.find((b) => b.id === w.brandId);
      if (!brand) return null;
      const entry = data.sales.brands[w.brandId];
      const t = data.tracked.items[watchKey(w.brandId, w.handle)] || (entry?.items || []).find((i) => i.handle === w.handle);
      const img = t && thumb(fullImg(entry, t.img), 120);
      return h('div', { class: 'row' },
        img ? h('img', { src: img, alt: '', loading: 'lazy' }) : null,
        h('div', { class: 'grow' },
          h('a', { class: 'title', href: productUrl(brand, w.handle), target: '_blank', rel: 'noopener' }, t?.title || w.handle),
          h('div', { class: 'body' }, t
            ? `${brand.name} · ${money(t.price)}${t.was ? ` (was ${money(t.was)}, -${t.off}%)` : ''}${t.missing ? ' · no longer listed' : t.available === false ? ' · sold out' : ''}`
            : `${brand.name} · price appears after the next check`)),
        h('button', { class: 'ghost danger', onclick: () => toggleStar(w.brandId, w.handle) }, 'Remove'));
    });
    return [
      h('p', { class: 'muted' }, 'You get an alert when the price of a starred item drops, or when it comes back in stock.'),
      rows.some(Boolean) ? h('div', { class: 'list' }, rows) : h('div', { class: 'empty' }, 'No starred items yet. Tap the star on any sale item, or paste a product link below.'),
      h('h2', {}, 'Star a product by its link'),
      h('div', { class: 'panel' }, link, h('div', { class: 'actions' }, h('button', { class: 'btn', disabled: !canEdit(), onclick: () => trackByLink(link) }, 'Star this product'))),
    ];
  }

  function alertsView() {
    if (!data.alerts.length) return [h('div', { class: 'empty' }, 'No alerts yet. They appear here when a sale starts, new items go on sale, or a starred price drops.')];
    return [h('div', { class: 'list' }, data.alerts.map((a) => h('div', { class: 'row' },
      h('div', { class: 'grow' },
        safeUrl(a.url) ? h('a', { class: 'title', href: a.url, target: '_blank', rel: 'noopener' }, a.title) : h('div', { class: 'title' }, a.title),
        h('div', { class: 'body' }, a.body || '')),
      h('span', { class: 'muted' }, ago(a.at)))))];
  }

  function brandsView() {
    const rows = data.brands.map((b) => {
      const s = data.sales.brands[b.id];
      const status = !s ? h('span', { class: 'pill ok' }, 'not checked yet')
        : s.ok === false ? h('span', { class: 'pill' }, 'check failed')
        : h('span', { class: 'pill ok' }, `${s.items.length} on sale`);
      return h('div', { class: 'row' },
        h('div', { class: 'grow' },
          h('a', { class: 'title', href: safeUrl(b.url) || '#', target: '_blank', rel: 'noopener' }, b.name),
          h('div', { class: 'body' }, !s ? b.url : s.ok === false ? `${s.error} (tried ${ago(s.failedAt)})` : `${s.products} products · up to ${s.maxOff}% off · checked ${ago(s.checkedAt)}`)),
        status,
        h('button', { class: 'ghost danger', disabled: !canEdit(), onclick: () => removeBrand(b) }, 'Remove'));
    });
    const form = h('form', { class: 'panel', onsubmit: (e) => { e.preventDefault(); addBrand(e.target); } },
      h('div', { class: 'two' },
        h('div', {}, h('label', { for: 'f-name' }, 'Brand name'), h('input', { id: 'f-name', name: 'name', type: 'text', placeholder: 'Cougar', required: true })),
        h('div', {}, h('label', { for: 'f-url' }, 'Website'), h('input', { id: 'f-url', name: 'url', type: 'text', placeholder: 'cougar.com.pk', required: true }))),
      h('details', {}, h('summary', {}, 'More options'),
        h('label', { for: 'f-col' }, 'Only watch one collection (optional), for example “sale”'),
        h('input', { id: 'f-col', name: 'collection', type: 'text', placeholder: 'sale' }),
        h('label', { for: 'f-feed' }, 'Feed address, if different from the website (optional)'),
        h('input', { id: 'f-feed', name: 'feedUrl', type: 'text', placeholder: 'brand-name.myshopify.com' })),
      h('div', { class: 'actions' },
        h('button', { class: 'btn primary', type: 'submit', disabled: !canEdit() }, 'Add brand'),
        h('button', { class: 'btn', type: 'button', disabled: !canEdit(), onclick: () => checkNow().then(() => toast('Check started. Reload in a few minutes.')).catch((err) => toast(err.message)) }, 'Check all brands now')));
    return [
      canEdit() ? null : h('p', { class: 'muted' }, 'Read-only: add your GitHub token in Settings to add or remove brands.'),
      h('div', { class: 'list' }, rows),
      h('h2', {}, 'Add a brand'),
      form,
      h('p', { class: 'muted' }, 'Works with brands whose shop runs on Shopify (most Pakistani clothing brands). Other sites show “check failed”.'),
    ];
  }

  function settingsView() {
    const repo = h('input', { type: 'text', value: cfg.repo, placeholder: 'yourname/sale-watch', autocapitalize: 'off', spellcheck: false });
    const branch = h('input', { type: 'text', value: cfg.branch, autocapitalize: 'off', spellcheck: false });
    const token = h('input', { type: 'password', value: cfg.token, placeholder: 'github_pat_…', autocomplete: 'off' });
    const save = () => {
      Object.assign(cfg, { repo: repo.value.trim().replace(/^https:\/\/github\.com\//, '').replace(/\/+$/, ''), branch: branch.value.trim() || 'main', token: token.value.trim() });
      localStorage.setItem('salewatch.cfg', JSON.stringify(cfg));
      toast('Saved.');
      load();
    };
    return [
      ui.error && ui.error !== 'setup' ? h('div', { class: 'panel danger' }, ui.error) : null,
      isLocal ? h('div', { class: 'panel' }, h('strong', {}, 'Running on this computer. '), 'Changes are saved straight to the project folder, so no GitHub details are needed here.') : null,
      h('h2', {}, 'GitHub'),
      h('div', { class: 'panel' },
        h('p', { class: 'muted' }, 'The sale data lives in your GitHub repo. The repo name is enough to view it. The token is only needed to add or remove brands, star items, or start a check from here. It is kept on this device only.'),
        h('label', {}, 'Repo'), repo,
        h('label', {}, 'Branch'), branch,
        h('label', {}, 'Token (fine-grained, this repo only: Contents and Actions, read and write)'), token,
        h('div', { class: 'actions' }, h('button', { class: 'btn primary', onclick: save }, 'Save'))),
      h('h2', {}, 'Phone notifications'),
      h('div', { class: 'panel' },
        h('ol', { class: 'steps' },
          h('li', {}, 'Install the free “ntfy” app (Play Store or App Store).'),
          h('li', {}, 'In ntfy, tap + and subscribe to your topic name (the same long name you saved as NTFY_TOPIC).'),
          h('li', {}, 'That is all. Alerts from every check arrive there, and tapping one opens the brand or product.')),
        h('p', { class: 'muted' }, 'Anyone who knows the topic name can read the alerts, so keep the name long and private.')),
    ];
  }

  function render() {
    for (const b of document.querySelectorAll('#tabs button')) b.classList.toggle('on', b.dataset.tab === ui.tab);
    const views = { sales: salesView, starred: starredView, alerts: alertsView, brands: brandsView, settings: settingsView };
    const error = ui.error && ui.error !== 'setup' && ui.tab !== 'settings' ? h('div', { class: 'panel danger' }, ui.error) : null;
    const setup = ui.error === 'setup' ? h('div', { class: 'panel' }, 'Enter your GitHub repo below so the app knows where to read the sale data from.') : null;
    view.replaceChildren(...[error, setup, ...views[ui.tab]()].flat().filter(Boolean));
  }

  document.getElementById('tabs').addEventListener('click', (e) => {
    const tab = e.target.closest('button')?.dataset.tab;
    if (!tab) return;
    ui.tab = tab;
    render();
    window.scrollTo(0, 0);
  });
  document.getElementById('refresh').addEventListener('click', () => load().then(() => toast('Reloaded.')));

  load();
})();
