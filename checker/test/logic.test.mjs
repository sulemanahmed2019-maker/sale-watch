import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRobots, isAllowed } from '../lib/robots.mjs';
import { summarize } from '../lib/shopify.mjs';
import { diffBrand, diffTracked } from '../lib/diff.mjs';

const robots = `User-agent: *\nDisallow: /cart\nDisallow: /collections/*sort_by*\nDisallow: /search\nAllow: /search/\n\nUser-agent: badbot\nDisallow: /\n`;

test('robots: feed allowed, blocked paths refused', () => {
  const rules = parseRobots(robots);
  assert.equal(isAllowed(rules, '/products.json?limit=250&page=1'), true);
  assert.equal(isAllowed(rules, '/cart'), false);
  assert.equal(isAllowed(rules, '/collections/men?sort_by=price'), false);
  assert.equal(isAllowed(rules, '/search/'), true);
  assert.equal(isAllowed(parseRobots('User-agent: *\nDisallow: /'), '/products.json'), false);
  assert.equal(isAllowed(parseRobots('User-agent: sale-watch\nDisallow: /products.json\n\nUser-agent: *\nDisallow:'), '/products.json'), false);
});

test('summarize: lowest price, sale only when the old price is higher', () => {
  const p = summarize({ id: 1, handle: 'tee', title: 'Tee', variants: [
    { price: '1500.00', compare_at_price: '3000.00', available: false },
    { price: '1500.00', compare_at_price: null, available: true },
  ] });
  assert.deepEqual([p.price, p.was, p.off, p.available], [1500, 3000, 50, true]);
  assert.equal(summarize({ id: 2, handle: 'x', variants: [{ price: '900', compare_at_price: '900' }] }).was, 0);
});

test('alerts: sale start, new items, quiet when nothing changed', () => {
  const brand = { id: 'b', name: 'Brand', url: 'https://b.example' };
  const item = (id, off = 30) => ({ id, handle: `h${id}`, title: `Item ${id}`, price: 700, was: 1000, off });
  assert.equal(diffBrand(brand, undefined, [item(1)])[0].kind, 'watching');
  assert.equal(diffBrand(brand, { checkedAt: 'x', items: [], maxOff: 0 }, [item(1)])[0].kind, 'sale-started');
  const prev = { checkedAt: 'x', items: [item(1)], maxOff: 30 };
  assert.equal(diffBrand(brand, prev, [item(1)]).length, 0);
  assert.equal(diffBrand(brand, prev, [item(1), item(2)]).length, 0);
  assert.equal(diffBrand(brand, prev, [item(1), item(2), item(3), item(4)])[0].kind, 'new-items');
  assert.equal(diffBrand(brand, prev, [item(1, 50)])[0].kind, 'deeper');
});

test('starred item: price drop and back in stock', () => {
  const brand = { id: 'b', name: 'Brand', url: 'https://b.example/' };
  const now = { handle: 'tee', title: 'Tee', price: 800, available: true };
  assert.equal(diffTracked(brand, { price: 1000, available: true }, now)[0].kind, 'price-drop');
  assert.equal(diffTracked(brand, { price: 800, available: false }, now)[0].kind, 'back-in-stock');
  assert.equal(diffTracked(brand, { price: 800, available: true }, now).length, 0);
  assert.equal(diffTracked(brand, undefined, now).length, 0);
});
