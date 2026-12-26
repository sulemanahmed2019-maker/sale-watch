// Reads a Shopify store's public product feed (/products.json).
// Most of the brands in this tool run on Shopify, and the feed gives the price and the
// "was" price of every product, so no page scraping is needed.

import { isAllowed, loadRobots } from './robots.mjs';

export class FeedError extends Error {}

const origin = (url) => new URL(url).origin;

/** One row per product: lowest current price, its "was" price, and the discount. */
export function summarize(product) {
  let best = null;
  let available = false;
  for (const v of product.variants ?? []) {
    const price = Number(v.price);
    if (!Number.isFinite(price)) continue;
    const compare = Number(v.compare_at_price);
    const was = Number.isFinite(compare) && compare > price ? compare : 0;
    if (v.available !== false) available = true;
    if (!best || price < best.price || (price === best.price && was > best.was)) best = { price, was };
  }
  if (!best) return null;
  return {
    id: product.id,
    handle: product.handle,
    title: String(product.title ?? '').slice(0, 140),
    type: String(product.product_type ?? '').slice(0, 60),
    price: best.price,
    was: best.was,
    off: best.was ? Math.round((1 - best.price / best.was) * 100) : 0,
    img: product.images?.[0]?.src ?? product.image?.src ?? '',
    available,
  };
}

/**
 * Fetches every product of a brand (or of one collection when brand.collection is set).
 * Returns a Map of handle → summary.
 */
export async function fetchCatalog(brand, http, { maxPages = 40, log = () => {} } = {}) {
  const base = origin(brand.feedUrl || brand.url);
  const rules = await loadRobots(base, http);
  const path = brand.collection
    ? `/collections/${encodeURIComponent(brand.collection)}/products.json`
    : '/products.json';
  const catalog = new Map();

  for (let page = 1; page <= maxPages; page++) {
    const pathWithQuery = `${path}?limit=250&page=${page}`;
    if (!isAllowed(rules, pathWithQuery)) {
      throw new FeedError(`robots.txt of ${new URL(base).host} does not allow reading ${path}`);
    }
    const res = await http.get(base + pathWithQuery);
    if (!res.ok) throw new FeedError(`The product feed answered ${res.status}`);
    let body;
    try {
      body = await res.json();
    } catch {
      throw new FeedError('No Shopify product feed at this address (the site may use another shop system)');
    }
    if (!Array.isArray(body?.products)) {
      throw new FeedError('No Shopify product feed at this address (the site may use another shop system)');
    }
    for (const p of body.products) {
      const row = summarize(p);
      if (row?.handle) catalog.set(row.handle, row);
    }
    log(`  page ${page}: ${body.products.length} products`);
    if (body.products.length < 250) break;
  }
  return catalog;
}

/** One product by its handle, for a tracked item that is not in the scanned set. */
export async function fetchProduct(brand, handle, http) {
  const base = origin(brand.feedUrl || brand.url);
  const rules = await loadRobots(base, http);
  const path = `/products/${encodeURIComponent(handle)}.json`;
  if (!isAllowed(rules, path)) return null;
  const res = await http.get(base + path);
  if (!res.ok) return null;
  const body = await res.json().catch(() => null);
  return body?.product ? summarize(body.product) : null;
}
