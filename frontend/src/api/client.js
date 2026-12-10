import { isRateLimited, rateLimitMessage } from './rateLimit.js';

// Empty by default: the browser calls same-origin paths and the dev proxy (or a
// deployment rewrite) forwards them to the API (ADR 0008).
const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '');
const REQUEST_TIMEOUT_MS = 5000;

let csrfToken = null;

function setCsrfToken(value) {
  csrfToken = typeof value === 'string' ? value : null;
}

async function request(path, { method = 'GET', body } = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  const headers = { accept: 'application/json' };

  if (body !== undefined) headers['content-type'] = 'application/json';
  if (method !== 'GET' && csrfToken) headers['x-csrf-token'] = csrfToken;

  try {
    const response = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'same-origin',
      signal: controller.signal,
    });
    const payload = response.status === 204 ? null : await response.json().catch(() => null);

    return {
      ok: response.ok,
      status: response.status,
      body: payload,
      retryAfter: response.headers?.get?.('retry-after') ?? null,
    };
  } catch (error) {
    return {
      ok: false,
      status: 0,
      body: null,
      retryAfter: null,
      networkError: error?.name === 'AbortError' ? 'timeout' : 'unreachable',
    };
  } finally {
    clearTimeout(timeout);
  }
}

const ERROR_CODE_MESSAGES = Object.freeze({
  EXCEPTION_NOT_OPEN: 'This exception was already acknowledged or resolved. Reload the shipment.',
});

export function errorMessage(result) {
  if (!result) return 'The request could not be completed.';
  if (result.networkError === 'timeout') {
    return 'The API did not respond before the request timed out.';
  }
  if (result.networkError) return 'The API could not be reached from this browser.';
  if (isRateLimited(result)) return rateLimitMessage(result);

  const code = result.body?.error?.code;
  if (code && ERROR_CODE_MESSAGES[code]) return ERROR_CODE_MESSAGES[code];

  return result.body?.error?.message ?? 'The request could not be completed.';
}

export async function checkReadiness() {
  const checkedAt = new Date().toISOString();
  const result = await request('/ready');

  if (result.status === 0) {
    return {
      reachable: false,
      ready: false,
      status: result.networkError,
      checks: null,
      checkedAt,
    };
  }

  return {
    reachable: true,
    ready: result.ok,
    status: result.body?.status ?? `http_${result.status}`,
    checks: result.body?.checks ?? null,
    checkedAt,
  };
}

export async function loadSession() {
  const result = await request('/api/v1/auth/session');
  if (result.ok) setCsrfToken(result.body?.csrfToken);
  return result;
}

export async function signIn(email, password) {
  const result = await request('/api/v1/auth/login', {
    method: 'POST',
    body: { email, password },
  });
  if (result.ok) setCsrfToken(result.body?.csrfToken);
  return result;
}

export async function signOut() {
  const result = await request('/api/v1/auth/logout', { method: 'POST' });
  if (result.ok || result.status === 401) setCsrfToken(null);
  return result;
}

function toCoordinatePair(value) {
  if (Array.isArray(value) && value.length === 2) return value;
  if (
    value?.type === 'Point' &&
    Array.isArray(value.coordinates) &&
    value.coordinates.length === 2
  ) {
    return value.coordinates;
  }
  return null;
}

function toPlace(place) {
  if (!place) return null;
  return { label: place.label ?? null, point: toCoordinatePair(place.point) };
}

// The API speaks GeoJSON points; the map and list components work with
// [longitude, latitude] pairs, so the boundary converts once here.
export function normalizeShipment(shipment) {
  if (!shipment) return null;

  return {
    ...shipment,
    origin: toPlace(shipment.origin),
    destination: toPlace(shipment.destination),
    currentLocation: shipment.currentLocation
      ? {
          ...shipment.currentLocation,
          point: toCoordinatePair(shipment.currentLocation.point),
        }
      : null,
  };
}

export async function listShipments(query = '') {
  const result = await request(`/api/v1/shipments${query ? `?${query}` : ''}`);
  if (!result.ok || !Array.isArray(result.body?.shipments)) return result;

  return {
    ...result,
    body: { ...result.body, shipments: result.body.shipments.map(normalizeShipment) },
  };
}

export async function listMapShipments(query) {
  const result = await request(`/api/v1/map/shipments${query ? `?${query}` : ''}`);
  if (!result.ok || !Array.isArray(result.body?.shipments)) return result;

  return {
    ...result,
    body: { ...result.body, shipments: result.body.shipments.map(normalizeShipment) },
  };
}

export async function createShipment(input) {
  const result = await request('/api/v1/shipments', { method: 'POST', body: input });
  if (!result.ok) return result;

  return { ...result, body: normalizeShipment(result.body) };
}

export async function listCarriers() {
  return request('/api/v1/carriers');
}

// ADR 0019: storage areas are organization-owned. `capacityUnits: null` means
// uncapped, so it is preserved rather than defaulted to a number.
export function normalizeStorageArea(storageArea) {
  if (!storageArea) return null;

  return {
    ...storageArea,
    capacityUnits: Number.isInteger(storageArea.capacityUnits)
      ? storageArea.capacityUnits
      : null,
    uncapped: !Number.isInteger(storageArea.capacityUnits),
    hubs: Array.isArray(storageArea.hubs) ? storageArea.hubs : [],
  };
}

export async function listStorageAreas() {
  const result = await request('/api/v1/storage-areas');
  if (!result.ok || !Array.isArray(result.body?.storageAreas)) return result;

  return { ...result, body: { ...result.body, storageAreas: result.body.storageAreas.map(normalizeStorageArea) } };
}

export async function createStorageArea(input) {
  const result = await request('/api/v1/storage-areas', { method: 'POST', body: input });
  if (!result.ok) return result;

  return { ...result, body: normalizeStorageArea(result.body) };
}

export async function updateStorageArea(storageAreaId, patch) {
  const result = await request(`/api/v1/storage-areas/${encodeURIComponent(storageAreaId)}`, {
    method: 'PATCH',
    body: patch,
  });
  if (!result.ok) return result;

  return { ...result, body: normalizeStorageArea(result.body) };
}

export async function addHubToStorageArea(storageAreaId, hubId) {
  const result = await request(`/api/v1/storage-areas/${encodeURIComponent(storageAreaId)}/hubs`, {
    method: 'POST',
    body: { hubId },
  });
  if (!result.ok) return result;

  return { ...result, body: normalizeStorageArea(result.body) };
}

export async function removeHubFromStorageArea(storageAreaId, hubId) {
  return request(`/api/v1/storage-areas/${encodeURIComponent(storageAreaId)}/hubs/${encodeURIComponent(hubId)}`, {
    method: 'DELETE',
  });
}

export async function listHubStorageAreas(hubId) {
  const result = await request(`/api/v1/hubs/${encodeURIComponent(hubId)}/storage-areas`);
  if (!result.ok || !Array.isArray(result.body?.storageAreas)) return result;

  return {
    ...result,
    body: { ...result.body, storageAreas: result.body.storageAreas.map(normalizeStorageArea) },
  };
}

// Hubs are context, not status: they carry a GeoJSON point or nothing at all.
// A hub without a usable point is dropped from the map rather than placed at a
// fabricated coordinate (FR-SH-08 applies the same rule to shipments).
export function normalizeHub(hub) {
  if (!hub) return null;

  return {
    ...hub,
    point: toCoordinatePair(hub.location),
    status: hub.status ?? 'active',
  };
}

export async function listHubs() {
  const result = await request('/api/v1/hubs');
  if (!result.ok || !Array.isArray(result.body?.hubs)) return result;

  return {
    ...result,
    body: {
      ...result.body,
      hubs: result.body.hubs.map(normalizeHub).filter((hub) => hub && hub.point),
    },
  };
}

export async function switchOrganization(organizationId) {
  const result = await request('/api/v1/auth/session/active-organization', {
    method: 'POST',
    body: { organizationId },
  });
  if (result.ok) setCsrfToken(result.body?.csrfToken);
  return result;
}

export async function createCarrier(name) {
  return request('/api/v1/carriers', { method: 'POST', body: { name } });
}

export async function getAnalyticsOverview(query) {
  return request(`/api/v1/analytics/overview${query ? `?${query}` : ''}`);
}

export async function getAnalyticsThroughput(query) {
  return request(`/api/v1/analytics/throughput${query ? `?${query}` : ''}`);
}

// N7: hub-to-hub volume and coverage gaps, scoped like the other charts.
export async function getAnalyticsNetwork(query) {
  return request(`/api/v1/analytics/network${query ? `?${query}` : ''}`);
}

export async function listShipmentAudit(shipmentId) {
  return request(`/api/v1/shipments/${encodeURIComponent(shipmentId)}/audit`);
}

export async function listShipmentEvents(shipmentId) {
  return request(`/api/v1/shipments/${encodeURIComponent(shipmentId)}/events`);
}

export async function getShipment(shipmentId) {
  const result = await request(`/api/v1/shipments/${encodeURIComponent(shipmentId)}`);
  if (!result.ok) return result;

  return { ...result, body: normalizeShipment(result.body) };
}

function changeBody(note) {
  const text = typeof note === 'string' ? note.trim() : '';
  return text ? { note: text } : {};
}

export async function changeShipmentStatus(shipmentId, status, note) {
  const result = await request(`/api/v1/shipments/${encodeURIComponent(shipmentId)}/status`, {
    method: 'POST',
    body: { status, ...changeBody(note) },
  });
  if (!result.ok) return result;

  return { ...result, body: normalizeShipment(result.body) };
}

export async function addShipmentNote(shipmentId, note) {
  const result = await request(`/api/v1/shipments/${encodeURIComponent(shipmentId)}/notes`, {
    method: 'POST',
    body: { note },
  });
  if (!result.ok) return result;

  return { ...result, body: normalizeShipment(result.body) };
}

export async function assignShipmentCarrier(shipmentId, carrierId, note) {
  const result = await request(
    `/api/v1/shipments/${encodeURIComponent(shipmentId)}/assign-carrier`,
    { method: 'POST', body: { carrierId, ...changeBody(note) } },
  );
  if (!result.ok) return result;

  return { ...result, body: normalizeShipment(result.body) };
}

export async function acknowledgeShipmentException(shipmentId, note) {
  const result = await request(
    `/api/v1/shipments/${encodeURIComponent(shipmentId)}/exception/acknowledge`,
    { method: 'POST', body: changeBody(note) },
  );
  if (!result.ok) return result;

  return { ...result, body: normalizeShipment(result.body) };
}

export async function resolveShipmentException(shipmentId, note) {
  const result = await request(
    `/api/v1/shipments/${encodeURIComponent(shipmentId)}/exception/resolve`,
    { method: 'POST', body: { note } },
  );
  if (!result.ok) return result;

  return { ...result, body: normalizeShipment(result.body) };
}

// Phase 3 fulfillment reads and writes. Stock values are always server-derived
// from the ledger; the client never sends an on-hand number.
export async function listProducts() {
  return request('/api/v1/products');
}

export async function createProduct(input) {
  return request('/api/v1/products', { method: 'POST', body: input });
}

export async function listProductCategories() {
  return request('/api/v1/product-categories');
}

export async function getHubStock(hubId, query = '') {
  return request(
    `/api/v1/hubs/${encodeURIComponent(hubId)}/stock${query ? `?${query}` : ''}`,
  );
}

export async function listHubBatches(hubId, query = '') {
  return request(
    `/api/v1/hubs/${encodeURIComponent(hubId)}/batches${query ? `?${query}` : ''}`,
  );
}

export async function receiveStock(input) {
  return request('/api/v1/inventory/receipts', { method: 'POST', body: input });
}

export async function writeOffStock(input) {
  return request('/api/v1/inventory/write-offs', { method: 'POST', body: input });
}

// Order legs are shipments, so their places cross the same GeoJSON → pair
// boundary as every other shipment before the map sees them.
function normalizeOrder(order) {
  if (!order) return order;
  return {
    ...order,
    shipments: (order.shipments ?? []).map((leg) => ({
      ...leg,
      origin: toPlace(leg.origin),
      destination: toPlace(leg.destination),
      currentLocation: leg.currentLocation
        ? { ...leg.currentLocation, point: toCoordinatePair(leg.currentLocation.point) }
        : null,
    })),
  };
}

async function orderRequest(path, options) {
  const result = await request(path, options);
  if (!result.ok) return result;
  return { ...result, body: normalizeOrder(result.body) };
}

export async function listOrders() {
  const result = await request('/api/v1/orders');
  if (!result.ok || !Array.isArray(result.body?.orders)) return result;
  return { ...result, body: { ...result.body, orders: result.body.orders.map(normalizeOrder) } };
}

export async function createOrder(input) {
  return orderRequest('/api/v1/orders', { method: 'POST', body: input });
}

export async function allocateOrder(orderId) {
  return orderRequest(`/api/v1/orders/${encodeURIComponent(orderId)}/allocate`, { method: 'POST' });
}

export async function dispatchOrder(orderId) {
  return orderRequest(`/api/v1/orders/${encodeURIComponent(orderId)}/dispatch`, { method: 'POST' });
}

export async function cancelOrder(orderId) {
  return orderRequest(`/api/v1/orders/${encodeURIComponent(orderId)}/cancel`, { method: 'POST' });
}

// ADR 0022 / N5: the receive gate. Booking a transfer in releases the next
// planned leg (another transfer or the customer delivery).
export async function receiveTransfer(shipmentId) {
  return request(`/api/v1/shipments/${encodeURIComponent(shipmentId)}/receive`, {
    method: 'POST',
  });
}

// ADR 0020: the geographic hub network is separate from storage areas.
export async function listNetwork() {
  return request('/api/v1/network');
}

export async function createNetworkZone(input) {
  return request('/api/v1/network-zones', { method: 'POST', body: input });
}

export async function updateNetworkZone(networkZoneId, patch) {
  return request(`/api/v1/network-zones/${encodeURIComponent(networkZoneId)}`, {
    method: 'PATCH',
    body: patch,
  });
}

export async function assignHubNetwork(hubId, input) {
  return request(`/api/v1/hubs/${encodeURIComponent(hubId)}/network`, {
    method: 'PATCH',
    body: input,
  });
}

export async function createHub(input) {
  return request('/api/v1/hubs', { method: 'POST', body: input });
}

// ADR 0021: transport services available for an order.
export async function listTransportServices() {
  return request('/api/v1/transport-services');
}

export async function createTransportService(input) {
  return request('/api/v1/transport-services', { method: 'POST', body: input });
}

// ADR 0022: derived journey for one order.
export async function getOrderJourney(orderId) {
  return request(`/api/v1/orders/${encodeURIComponent(orderId)}/journey`);
}
