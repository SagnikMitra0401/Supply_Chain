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
