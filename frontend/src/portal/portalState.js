// C5: the portal's vocabulary. A customer never sees "allocated", "at_hub" or a
// raw status code, so every label here is plain language.
export const BAND_LABELS = Object.freeze({
  in_stock: 'In stock',
  low: 'Low stock',
  out_of_stock: 'Out of stock',
  unknown: 'Add a delivery address',
});

export const BAND_TONES = Object.freeze({
  in_stock: 'good',
  low: 'warn',
  out_of_stock: 'bad',
  unknown: 'idle',
});

export function bandLabel(band) {
  return BAND_LABELS[band] ?? BAND_LABELS.unknown;
}

// C14: the fixed cancellation reasons, the same list the server validates.
// The label the customer reads back comes from the server's order resource.
export const CANCEL_REASONS = Object.freeze([
  { code: 'ordered_mistake', label: 'Ordered by mistake' },
  { code: 'wrong_items', label: 'Wrong items or quantities' },
  { code: 'no_longer_needed', label: 'No longer needed' },
  { code: 'duplicate', label: 'Duplicate order' },
  { code: 'other', label: 'Other reason' },
]);

export function progressPercent(steps = []) {
  if (steps.length === 0) return 0;
  const done = steps.filter((step) => step.status === 'done').length;
  const current = steps.some((step) => step.status === 'current') ? 1 : 0;
  return Math.round(((done + current * 0.5) / steps.length) * 100);
}

// C8: a customer can cancel until the stock leaves a hub. Once a leg is moving
// the customer must ask for a return instead, so the button is not offered.
const SHIPPED_STAGES = new Set(['in_transit', 'at_local_hub', 'out_for_delivery']);

export function canCancelOrder(order) {
  if (!order) return false;
  return order.stage !== 'cancelled' && order.stage !== 'delivered' && !SHIPPED_STAGES.has(order.stage);
}

// C9: the picker reads names only. A missing name still yields a usable label
// instead of an empty option.
export function addressLabel(address) {
  const label = typeof address?.label === 'string' ? address.label.trim() : '';
  return label.length > 0 ? label : 'Saved address';
}

// C10: rebuild a cart from a past order. A line whose product is no longer in
// the catalogue is dropped, and the caller tells the customer by name.
export function reorderLines(orderLines = [], products = []) {
  const byId = new Map(products.map((product) => [product.id, product]));
  const lines = [];
  const dropped = [];

  for (const line of orderLines) {
    const product = line.productId ? byId.get(line.productId) : null;
    if (!product) {
      dropped.push(line.name ?? line.sku ?? 'Item');
      continue;
    }
    lines.push({
      productId: product.id,
      sku: product.sku,
      name: product.name,
      unit: product.unit,
      quantity: line.quantity,
    });
  }

  return { lines, dropped };
}

export function chosenAddress(addresses = [], addressId = '') {
  return (
    addresses.find((address) => address.id === addressId) ??
    addresses.find((address) => address.isDefault) ??
    addresses[0] ??
    null
  );
}

// A customer adds a site with a name and map coordinates. The API validates the
// same rules; this helper only keeps the form honest before the request.
export function validateAddressDraft({ label = '', latitude = '', longitude = '' } = {}) {
  const name = String(label).trim();
  if (name.length === 0) return { ok: false, error: 'Give this address a name.' };
  if (name.length > 80) return { ok: false, error: 'Keep the name under 80 characters.' };

  const latitudeText = String(latitude).trim();
  const longitudeText = String(longitude).trim();
  if (!latitudeText || !longitudeText) {
    return { ok: false, error: 'Set both latitude and longitude.' };
  }
  const lat = Number(latitudeText);
  const lon = Number(longitudeText);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return { ok: false, error: 'Latitude and longitude must be numbers.' };
  }
  if (lat < -90 || lat > 90) {
    return { ok: false, error: 'Latitude must be between -90 and 90.' };
  }
  if (lon < -180 || lon > 180) {
    return { ok: false, error: 'Longitude must be between -180 and 180.' };
  }

  return {
    ok: true,
    input: { label: name, point: { type: 'Point', coordinates: [lon, lat] } },
  };
}

// C15: the storefront helpers. Product artwork, search and avatar initials are
// derived from what the catalogue already sends, so no new API is needed.
const GLYPH_RULES = [
  { kind: 'roll', pattern: /roll|tape|film|wrap|foil|sheet/i },
  { kind: 'valve', pattern: /valve|\btap\b|cock|\bgate\b|\bplug\b/i },
  { kind: 'gasket', pattern: /gasket|seal|ring|washer/i },
  { kind: 'fitting', pattern: /fitting|elbow|tee|flange|nut|bolt|coupl/i },
];

export function productGlyph(product = {}) {
  const text = `${product.name ?? ''} ${product.sku ?? ''}`;
  return GLYPH_RULES.find((rule) => rule.pattern.test(text))?.kind ?? 'box';
}

export function productTone(product = {}) {
  const text = `${product.sku ?? ''} ${product.name ?? ''}`;
  let hash = 0;
  for (let index = 0; index < text.length; index += 1) {
    hash = (hash * 31 + text.charCodeAt(index)) % 9973;
  }
  return (hash % 4) + 1;
}

export function filterProducts(products = [], query = '') {
  const needle = String(query).trim().toLowerCase();
  if (needle.length === 0) return products;
  return products.filter((product) =>
    `${product.name ?? ''} ${product.sku ?? ''}`.toLowerCase().includes(needle),
  );
}

export function initialsFor(value = '') {
  const words = String(value ?? '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

// The pill tone for an order. Delayed wins over the stage; a cancelled order is
// neutral, not an error.
export function stageTone(order = {}) {
  if (order.stage === 'cancelled') return 'neutral';
  if (order.stage === 'delivered') return 'good';
  if (order.delayed) return 'warn';
  if (order.stage === 'received' || order.stage === 'preparing') return 'brand';
  return 'info';
}

export function formatDateTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
}

// The promise always says "estimated": the transit figure is a service setting,
// not a measured arrival.
export function promiseLabel(promiseAt) {
  if (!promiseAt) return 'No estimate yet';
  return `Estimated ${formatDateTime(promiseAt)}`;
}

// C12: the Track panel names the basis of the estimate in one plain sentence,
// and says plainly when there is no estimate yet.
export function estimateNote(estimate) {
  if (!estimate?.at) return 'We post an estimate as soon as a delivery leg is planned.';
  if (estimate.basis === 'service') return 'Based on the transport service time.';
  if (estimate.basis === 'requested') return 'Based on the delivery date you asked for.';
  return 'This date can still change.';
}

export function previewSummary(sourcing) {
  if (!sourcing) return null;
  if (!sourcing.fullyCovered) {
    return 'This order cannot be covered from the network right now. Reduce the quantity or change the address.';
  }
  if (!sourcing.promise) {
    return 'Stock is available near this address. Choose a service to see an estimate.';
  }
  return `Available nearby. ${promiseLabel(sourcing.promise.estimateAt)}.`;
}
