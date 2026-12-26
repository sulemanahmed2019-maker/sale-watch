// Compares this check with the last one and decides what is worth an alert.

export const money = (n) => `Rs ${Math.round(n).toLocaleString('en-PK')}`;

const top = (items, n = 3) =>
  [...items]
    .sort((a, b) => b.off - a.off)
    .slice(0, n)
    .map((i) => `${i.title} ${money(i.price)} (-${i.off}%)`)
    .join('\n');

/**
 * prev: this brand's entry from the last successful check (or undefined on the first check).
 * items: products on sale now.
 */
export function diffBrand(brand, prev, items, { minNewItems = 3 } = {}) {
  const maxOff = items.reduce((m, i) => Math.max(m, i.off), 0);
  const base = { brandId: brand.id, brand: brand.name, url: brand.saleUrl || brand.url };

  if (!prev || !prev.checkedAt) {
    if (!items.length) return [];
    return [{ ...base, kind: 'watching', title: `${brand.name}: ${items.length} items on sale now`, body: `Up to ${maxOff}% off.\n${top(items)}` }];
  }

  const before = new Set((prev.items ?? []).map((i) => i.id));
  const fresh = items.filter((i) => !before.has(i.id));

  if (before.size === 0 && items.length > 0) {
    return [{ ...base, kind: 'sale-started', title: `${brand.name}: sale started`, body: `${items.length} items, up to ${maxOff}% off.\n${top(items)}` }];
  }
  if (fresh.length >= minNewItems) {
    return [{ ...base, kind: 'new-items', title: `${brand.name}: ${fresh.length} new items on sale`, body: top(fresh) }];
  }
  if (items.length && maxOff >= (prev.maxOff ?? 0) + 10) {
    return [{ ...base, kind: 'deeper', title: `${brand.name}: discounts now up to ${maxOff}%`, body: `Was up to ${prev.maxOff ?? 0}%.\n${top(items)}` }];
  }
  return [];
}

/** Alerts for one starred product: price went down, or it is back in stock. */
export function diffTracked(brand, before, now) {
  if (!before || !now) return [];
  const base = { brandId: brand.id, brand: brand.name, url: `${brand.url.replace(/\/$/, '')}/products/${now.handle}` };
  const alerts = [];
  if (now.price < before.price) {
    alerts.push({ ...base, kind: 'price-drop', title: `Price drop: ${now.title}`, body: `${brand.name}: ${money(before.price)} → ${money(now.price)}` });
  } else if (before.available === false && now.available) {
    alerts.push({ ...base, kind: 'back-in-stock', title: `Back in stock: ${now.title}`, body: `${brand.name}: ${money(now.price)}` });
  }
  return alerts;
}
