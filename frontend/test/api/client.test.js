import { afterEach, expect, test, vi } from 'vitest';
import {
  acknowledgeShipmentException,
  checkReadiness,
  createShipment,
  errorMessage,
  getShipment,
  listHubs,
  listShipments,
  normalizeHub,
  resolveShipmentException,
  signIn,
  switchOrganization,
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

test('turns a 429 into a retry message rather than a raw failure', () => {
  expect(errorMessage({ status: 429, retryAfter: '20', body: null })).toMatch(
    /rate limiting.*20 seconds/i,
  );
  expect(errorMessage({ status: 429, retryAfter: null, body: null })).toMatch(/rate limiting/i);
});

test('sends the CSRF header on an organization switch', async () => {
  const calls = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url, options = {}) => {
      calls.push({ url, options });
      if (url.endsWith('/auth/login')) {
        return jsonResponse(200, { csrfToken: 'csrf-1' });
      }
      return jsonResponse(200, { csrfToken: 'csrf-2', activeOrganizationId: 'org-2' });
    }),
  );

  await signIn('a@b.test', 'secret');
  const switched = await switchOrganization('org-2');

  expect(switched.ok).toBe(true);
  expect(calls[1].url).toBe('/api/v1/auth/session/active-organization');
  expect(calls[1].options.method).toBe('POST');
  expect(calls[1].options.headers['x-csrf-token']).toBe('csrf-1');
  expect(JSON.parse(calls[1].options.body)).toEqual({ organizationId: 'org-2' });
});

test('normalizes hub locations and drops hubs without a point', () => {
  const withPoint = normalizeHub({
    id: 'hub-1',
    name: 'Kolkata DC',
    location: { type: 'Point', coordinates: [88.36, 22.57] },
    status: 'active',
  });
  expect(withPoint.point).toEqual([88.36, 22.57]);
  expect(withPoint.status).toBe('active');

  expect(normalizeHub({ id: 'hub-2', name: 'No point', location: null }).point).toBe(null);
  expect(normalizeHub({ id: 'hub-3', name: 'Defaults' }).status).toBe('active');
});

test('listHubs filters out unplottable hubs instead of fabricating a point', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      jsonResponse(200, {
        hubs: [
          { id: 'a', name: 'A', location: { type: 'Point', coordinates: [88.36, 22.57] } },
          { id: 'b', name: 'B', location: null },
        ],
      }),
    ),
  );

  const result = await listHubs();
  expect(result.body.hubs.map((hub) => hub.id)).toEqual(['a']);
});

function exceptionResource(overrides = {}) {
  return {
    id: 'shp-1',
    reference: 'LIVE-1',
    origin: null,
    destination: null,
    currentLocation: null,
    exception: {
      state: 'acknowledged',
      openedAt: '2026-12-04T10:00:00.000Z',
      openedBy: 'user-1',
      acknowledgedAt: '2026-12-04T11:00:00.000Z',
      acknowledgedBy: 'user-2',
      resolvedAt: null,
      resolvedBy: null,
      resolutionNote: null,
    },
    ...overrides,
  };
}

test('acknowledge omits the note when blank and normalizes the response', async () => {
  const calls = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url, options = {}) => {
      calls.push({ url, options });
      return jsonResponse(200, exceptionResource());
    }),
  );

  const response = await acknowledgeShipmentException('shp-1', '   ');

  expect(calls.at(-1).url).toBe('/api/v1/shipments/shp-1/exception/acknowledge');
  expect(calls.at(-1).options.method).toBe('POST');
  expect(JSON.parse(calls.at(-1).options.body)).toEqual({});
  expect(response.body.exception.openedAt).toBe('2026-12-04T10:00:00.000Z');
  expect(response.body.exception.acknowledgedAt).toBe('2026-12-04T11:00:00.000Z');
});

test('acknowledge sends a trimmed note', async () => {
  let body;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url, options = {}) => {
      body = JSON.parse(options.body);
      return jsonResponse(200, exceptionResource());
    }),
  );

  await acknowledgeShipmentException('shp-1', '  Calling the carrier  ');
  expect(body).toEqual({ note: 'Calling the carrier' });
});

test('resolve always sends the note and keeps exception dates as returned', async () => {
  const calls = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url, options = {}) => {
      calls.push({ url, options });
      return jsonResponse(
        200,
        exceptionResource({
          exception: {
            state: 'resolved',
            openedAt: '2026-12-04T10:00:00.000Z',
            openedBy: 'user-1',
            acknowledgedAt: '2026-12-04T11:00:00.000Z',
            acknowledgedBy: 'user-2',
            resolvedAt: '2026-12-04T12:00:00.000Z',
            resolvedBy: 'user-3',
            resolutionNote: 'Route re-planned.',
          },
        }),
      );
    }),
  );

  const result = await resolveShipmentException('shp-1', 'Route re-planned.');

  expect(calls.at(-1).url).toBe('/api/v1/shipments/shp-1/exception/resolve');
  expect(calls.at(-1).options.method).toBe('POST');
  expect(JSON.parse(calls.at(-1).options.body)).toEqual({ note: 'Route re-planned.' });
  expect(result.body.exception.state).toBe('resolved');
  expect(result.body.exception.resolvedAt).toBe('2026-12-04T12:00:00.000Z');
  expect(result.body.exception.resolutionNote).toBe('Route re-planned.');
});

test('a 409 EXCEPTION_NOT_OPEN becomes a specific reload message', () => {
  expect(
    errorMessage({
      status: 409,
      body: {
        error: {
          code: 'EXCEPTION_NOT_OPEN',
          message: 'The exception is not open.',
        },
      },
    }),
  ).toMatch(/already acknowledged or resolved.*Reload the shipment/);
});

test('getShipment reads one shipment and normalizes its places', async () => {
  let url;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (requestUrl) => {
      url = requestUrl;
      return jsonResponse(200, {
        id: 'shp-9',
        reference: 'LIVE-9',
        origin: { label: null, point: { type: 'Point', coordinates: [88.1, 22.2] } },
        destination: null,
        currentLocation: null,
        exception: null,
      });
    }),
  );

  const response = await getShipment('shp-9');

  expect(url).toBe('/api/v1/shipments/shp-9');
  expect(response.body.origin.point).toEqual([88.1, 22.2]);
  expect(response.body.exception).toBe(null);
});
