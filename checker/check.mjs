// Sale Watch checker.
//   node checker/check.mjs               check every brand
//   node checker/check.mjs --only-new    check only brands that have never been checked
//   node checker/check.mjs --brand furor check one brand
//   node checker/check.mjs --quiet       do not send phone notifications
//
// Reads  site/data/brands.json and watchlist.json (you edit these from the dashboard).
// Writes site/data/sales.json, tracked.json and alerts.json (the dashboard shows these).

import { readFile, writeFile } from 'node:fs/promises';
import { makeHttp } from './lib/http.mjs';
import { fetchCatalog, fetchProduct } from './lib/shopify.mjs';
import { diffBrand, diffTracked } from './lib/diff.mjs';
import { sendAlerts } from './lib/notify.mjs';

const DATA = new URL('../site/data/', import.meta.url);
const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);

const config = {
  userAgent: process.env.SALEWATCH_USER_AGENT || 'sale-watch/1.0 (personal sale checker, a few visits a day)',
  delayMs: Number(process.env.SALEWATCH_DELAY_MS) || 2500,
  maxPages: Number(process.env.SALEWATCH_MAX_PAGES) || 100, // 250 a page; Shopify itself stops at 25,000 products
  minNewItems: Number(process.env.SALEWATCH_MIN_NEW_ITEMS) || 3,
  minDiscount: Number(process.env.SALEWATCH_MIN_DISCOUNT ?? 10), // smaller discounts are ignored
  maxAlertsKept: 300,
  topic: process.env.NTFY_TOPIC || '',
  ntfyServer: process.env.NTFY_SERVER || 'https://ntfy.sh',
  dashboardUrl: process.env.SALEWATCH_DASHBOARD_URL || '',
};

const log = (msg) => console.log(msg);

async function readJson(name, fallback) {
  try {
    return JSON.parse(await readFile(new URL(name, DATA), 'utf8'));
  } catch {
    return fallback;
  }
}
const writeJson = (name, value) => writeFile(new URL(name, DATA), JSON.stringify(value) + '\n');

/** Most images of a shop share one long address start; save it once per brand instead of on every item. */
function compactImages(items) {
  const clean = (src) => String(src || '').replace(/\?v=\d+$/, '');
  const first = clean(items.find((i) => i.img)?.img);
  const imgBase = first.slice(0, first.lastIndexOf('/') + 1);
  return {
    imgBase,
    items: items.map((i) => {
      const img = clean(i.img);
      return { ...i, img: imgBase && img.startsWith(imgBase) ? img.slice(imgBase.length) : img };
    }),
  };
}

const { brands = [] } = await readJson('brands.json', {});
const { items: watch = [] } = await readJson('watchlist.json', {});
const sales = await readJson('sales.json', { brands: {} });
const tracked = await readJson('tracked.json', { items: {} });
const history = await readJson('alerts.json', { alerts: [] });
sales.brands ??= {};
tracked.items ??= {};

const http = makeHttp({ userAgent: config.userAgent, delayMs: config.delayMs, log });
const now = () => new Date().toISOString();
const onlyBrand = option('--brand');
const newAlerts = [];

for (const brand of brands) {
  if (onlyBrand && brand.id !== onlyBrand) continue;
  const prev = sales.brands[brand.id];
  if (flag('--only-new') && prev) continue;

  log(`${brand.name} (${brand.url})`);
  let catalog;
  try {
    catalog = await fetchCatalog(brand, http, { maxPages: config.maxPages, log });
    // An empty answer is a glitch or a wrong address, never a real "no products".
    if (catalog.size === 0) throw new Error(prev?.products > 0 ? 'The feed came back empty' : 'The feed is empty at this address. Try the www address of the site, or its myshopify.com address as the feed address');
  } catch (err) {
    log(`  failed: ${err.message}`);
    sales.brands[brand.id] = { ...(prev ?? { items: [] }), ok: false, error: err.message, failedAt: now() };
    continue;
  }

  const items = [...catalog.values()]
    .filter((p) => p.was > 0 && p.available && p.off >= config.minDiscount)
    .map(({ available, ...rest }) => rest)
    .sort((a, b) => a.id - b.id); // steady order keeps the saved file's changes small
  newAlerts.push(...diffBrand(brand, prev, items, config));

  // Starred products of this brand.
  for (const w of watch.filter((x) => x.brandId === brand.id)) {
    const key = `${brand.id}/${w.handle}`;
    const before = tracked.items[key];
    const current = catalog.get(w.handle) ?? (await fetchProduct(brand, w.handle, http).catch(() => null));
    if (!current) {
      if (before) tracked.items[key] = { ...before, missing: true };
      continue;
    }
    newAlerts.push(...diffTracked(brand, before, current));
    tracked.items[key] = { ...current, brandId: brand.id, checkedAt: now() };
  }

  sales.brands[brand.id] = {
    ok: true,
    checkedAt: now(),
    products: catalog.size,
    maxOff: items.reduce((m, i) => Math.max(m, i.off), 0),
    ...compactImages(items),
  };
  log(`  ${catalog.size} products, ${items.length} on sale`);
}

// Forget brands and starred products that were removed in the dashboard.
const brandIds = new Set(brands.map((b) => b.id));
for (const id of Object.keys(sales.brands)) if (!brandIds.has(id)) delete sales.brands[id];
const watchKeys = new Set(watch.map((w) => `${w.brandId}/${w.handle}`));
for (const key of Object.keys(tracked.items)) if (!watchKeys.has(key)) delete tracked.items[key];

sales.updatedAt = now();
const stamped = newAlerts.map((a) => ({ at: now(), ...a }));
history.alerts = [...stamped.reverse(), ...(history.alerts ?? [])].slice(0, config.maxAlertsKept);

await writeJson('sales.json', sales);
await writeJson('tracked.json', tracked);
await writeJson('alerts.json', history);

const sent = flag('--quiet') ? 0 : await sendAlerts(newAlerts, { topic: config.topic, server: config.ntfyServer, dashboardUrl: config.dashboardUrl, log });
const failed = Object.values(sales.brands).filter((b) => b.ok === false).length;
log(`Done: ${newAlerts.length} alerts (${sent} sent to phone), ${failed} brands failed.`);
