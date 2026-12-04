import { afterEach, expect, test, vi } from 'vitest';
import {
  checkReadiness,
  createShipment,
  errorMessage,
  listShipments,
  signIn,
} from '../../src/api/client.js';

function jsonResponse(status, body) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

test('does not send a CSRF header before a token is issued', async () => {
  const calls = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url, options = {}) => {
      calls.push({ url, options });
      return jsonResponse(401, { error: { code: 'AUTH_REQUIRED' } });
    }),
  );

  const created = await createShipment({ reference: 'AB-2' });

  expect(created.status).toBe(401);
  expect(calls[0].options.headers['x-csrf-token']).toBeUndefined();
});

test('signs in, stores the CSRF token and sends it on creation', async () => {
  const calls = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url, options = {}) => {
      calls.push({ url, options });
      if (url.endsWith('/api/v1/auth/login')) {
        return jsonResponse(200, { csrfToken: 'csrf-123', user: { email: 'a@b.test' } });
      }
      return jsonResponse(201, { id: 'shp-1', reference: 'AB-1' });
    }),
  );

  const signedIn = await signIn('a@b.test', 'secret');
  const created = await createShipment({ reference: 'AB-1' });

  expect(signedIn.ok).toBe(true);
  expect(created.ok).toBe(true);

  expect(calls[0].url).toBe('/api/v1/auth/login');
  expect(calls[0].options.method).toBe('POST');
  expect(calls[0].options.credentials).toBe('same-origin');
  expect(JSON.parse(calls[0].options.body)).toEqual({
    email: 'a@b.test',
    password: 'secret',
  });

  expect(calls[1].url).toBe('/api/v1/shipments');
  expect(calls[1].options.headers['x-csrf-token']).toBe('csrf-123');
  expect(JSON.parse(calls[1].options.body)).toEqual({ reference: 'AB-1' });
});

test('normalizes GeoJSON shipment points to coordinate pairs', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      jsonResponse(200, {
        shipments: [
          {
            id: 'shp-1',
            origin: {
              label: 'Kolkata',
              point: { type: 'Point', coordinates: [88.36, 22.57] },
            },
            destination: {
              label: 'Mumbai',
              point: { type: 'Point', coordinates: [72.87, 19.07] },
            },
            currentLocation: null,
          },
        ],
      }),
    ),
  );

  const result = await listShipments();
  const [shipment] = result.body.shipments;

  expect(shipment.origin.point).toEqual([88.36, 22.57]);
  expect(shipment.destination.point).toEqual([72.87, 19.07]);
  expect(shipment.currentLocation).toBe(null);
});

test('sends filters as a bounded query string', async () => {
  const calls = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url) => {
      calls.push(url);
      return jsonResponse(200, { shipments: [] });
    }),
  );

  await listShipments('status=delayed&mode=live');

  expect(calls[0]).toBe('/api/v1/shipments?status=delayed&mode=live');
});

test('reports an unreachable API without throwing', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    }),
  );

  const readiness = await checkReadiness();

  expect(readiness.reachable).toBe(false);
  expect(readiness.ready).toBe(false);
  expect(readiness.status).toBe('unreachable');
});

test('extracts the documented error message', () => {
  expect(errorMessage({ networkError: 'timeout' })).toMatch(/timed out/);
  expect(errorMessage({ networkError: 'unreachable' })).toMatch(/could not be reached/);
  expect(
    errorMessage({
      status: 409,
      body: { error: { code: 'SHIPMENT_REFERENCE_TAKEN', message: 'Taken.' } },
    }),
  ).toBe('Taken.');
  expect(errorMessage(null)).toMatch(/could not be completed/);
});
