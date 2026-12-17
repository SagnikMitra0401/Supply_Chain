import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { MongoClient } from 'mongodb';
import { createApp } from '../../src/http/app.js';
import { createLogger } from '../../src/lib/logger.js';
import { createAuthStore } from '../../src/auth/store.js';
import { ensureIndexes } from '../../src/db/indexes.js';
import { hashPassword } from '../../src/auth/password.js';
import { testDatabase, resetTestDatabase } from '../../testkit/testDatabase.js';

const MONGODB_URI = process.env.MONGODB_URI;
const SKIP = MONGODB_URI ? false : 'MONGODB_URI is not set';
const PASSWORD = 'correct horse battery staple';
const CLIENT_ORIGIN = 'http://localhost:5173';

const point = (lng, lat) => ({ type: 'Point', coordinates: [lng, lat] });

test('network zones enforce one major and the satellite rule', { skip: SKIP }, async () => {
  const { uri, name } = testDatabase(MONGODB_URI);
  assert.ok(name.endsWith('_test'), 'refusing to run destructive tests on a non-test database');

  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 4000 });
  await client.connect();
  const db = client.db();
  await resetTestDatabase(db);
  await ensureIndexes(db);

  const auth = createAuthStore(db);
  const passwordHash = await hashPassword(PASSWORD);
  const org = await auth.createOrganization('Northwind Logistics');
  const admin = await auth.createUser({ email: 'network@nw.test', passwordHash });
  await auth.createMembership({ organizationId: org._id, userId: admin._id, role: 'org_admin' });

  const config = {
    nodeEnv: 'test',
    port: 0,
    mongodbUri: uri,
    clientOrigin: CLIENT_ORIGIN,
    logLevel: 'error',
    allowSimulation: true,
    rateLimit: { windowMs: 60_000, max: 20_000 },
  };
  const app = createApp({
    config,
    logger: createLogger('error', { log() {}, error() {} }),
    checkDatabase: async () => ({ latencyMs: 1 }),
    db,
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;

  const login = await fetch(`${base}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: CLIENT_ORIGIN },
    body: JSON.stringify({ email: 'network@nw.test', password: PASSWORD }),
  });
  assert.equal(login.status, 200);
  const loginBody = await login.json();
  const cookie = login.headers
    .getSetCookie()
    .map((line) => line.split(';')[0])
    .join('; ');
  const call = (method, path, body) =>
    fetch(`${base}${path}`, {
      method,
      headers: {
        cookie,
        origin: CLIENT_ORIGIN,
        'x-csrf-token': loginBody.csrfToken,
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });

  try {
    const west = await (await call('POST', '/api/v1/network-zones', {
      name: 'West',
      maxDeliveryRadiusKm: 200,
    })).json();
    assert.ok(west.id);
    assert.ok(Math.abs(west.estimatedAreaKm2 - Math.PI * 200 ** 2) < 1);

    const east = await (await call('POST', '/api/v1/network-zones', { name: 'East' })).json();

    const major = await (await call('POST', '/api/v1/hubs', {
      name: 'Pune Major',
      location: point(73.8567, 18.5204),
    })).json();
    const minor = await (await call('POST', '/api/v1/hubs', {
      name: 'Nashik Minor',
      location: point(73.7898, 19.9975),
    })).json();
    const other = await (await call('POST', '/api/v1/hubs', {
      name: 'Nagpur Minor',
      location: point(79.0882, 21.1458),
    })).json();

    // A zone cannot receive minors before it has a major.
    const minorWithoutMajor = await call('PATCH', `/api/v1/hubs/${minor.id}/network`, {
      role: 'minor',
      networkZoneId: west.id,
      coverageRadiusKm: 80,
    });
    assert.equal(minorWithoutMajor.status, 409);
    assert.equal((await minorWithoutMajor.json()).error.code, 'ZONE_MAJOR_REQUIRED');

    const majorResponse = await call('PATCH', `/api/v1/hubs/${major.id}/network`, {
      role: 'major',
      networkZoneId: west.id,
    });
    assert.equal(majorResponse.status, 200);
    const majorHub = await majorResponse.json();
    assert.equal(majorHub.networkRole, 'major');
    assert.equal(majorHub.effectiveRole, 'major');
    assert.equal(majorHub.tier, 'major');

    const secondMajor = await call('PATCH', `/api/v1/hubs/${other.id}/network`, {
      role: 'major',
      networkZoneId: west.id,
    });
    assert.equal(secondMajor.status, 409);
    assert.equal((await secondMajor.json()).error.code, 'ZONE_MAJOR_TAKEN');

    const minorResponse = await call('PATCH', `/api/v1/hubs/${minor.id}/network`, {
      role: 'minor',
      networkZoneId: west.id,
      coverageRadiusKm: 80,
    });
    assert.equal(minorResponse.status, 200);
    assert.equal((await minorResponse.json()).coverageRadiusKm, 80);

    // Moving the zone's only major while minors depend on it is refused.
    const moveMajor = await call('PATCH', `/api/v1/hubs/${major.id}/network`, {
      role: 'major',
      networkZoneId: east.id,
    });
    assert.equal(moveMajor.status, 409);
    assert.equal((await moveMajor.json()).error.code, 'ZONE_MAJOR_REQUIRED');

    // A satellite has no zone of its own and may only report to a major.
    const satellite = await (await call('POST', '/api/v1/hubs', {
      name: 'Goa Satellite',
      location: point(73.8278, 15.4909),
    })).json();
    const satelliteToMinor = await call('PATCH', `/api/v1/hubs/${satellite.id}/network`, {
      role: 'satellite',
      parentHubId: minor.id,
      coverageRadiusKm: 25,
    });
    assert.equal(satelliteToMinor.status, 409);
    assert.equal((await satelliteToMinor.json()).error.code, 'PARENT_NOT_MAJOR');

    const satelliteResponse = await call('PATCH', `/api/v1/hubs/${satellite.id}/network`, {
      role: 'satellite',
      parentHubId: major.id,
      coverageRadiusKm: 25,
    });
    assert.equal(satelliteResponse.status, 200);
    assert.equal((await satelliteResponse.json()).networkZoneId, null);

    const overview = await (await call('GET', '/api/v1/network')).json();
    const westGroup = overview.zones.find((zone) => zone.id === west.id);
    assert.equal(westGroup.major.id, major.id);
    assert.equal(westGroup.minors.length, 1);
    assert.equal(westGroup.satellites.length, 1);
    assert.equal(westGroup.hubCount, 3);
    assert.equal(overview.unassigned.length, 1, 'only the unconfigured hub is unassigned');
    assert.equal(overview.unassigned[0].id, other.id);

    // Transport services are code-unique and only act as catalogued promise
    // inputs; the journey stays derived from legs (ADR 0021/0022).
    const serviceResponse = await call('POST', '/api/v1/transport-services', {
      code: 'road-24',
      name: 'Road 24h',
      mode: 'road',
      serviceLevel: 'standard',
      transitHours: 24,
      capacityUnits: 50,
    });
    assert.equal(serviceResponse.status, 201);
    const service = await serviceResponse.json();
    assert.equal(service.code, 'ROAD-24');

    const duplicate = await call('POST', '/api/v1/transport-services', {
      code: 'ROAD-24',
      name: 'Duplicate',
      mode: 'road',
      transitHours: 12,
    });
    assert.equal(duplicate.status, 409);
    assert.equal((await duplicate.json()).error.code, 'TRANSPORT_CODE_TAKEN');

    const services = await (await call('GET', '/api/v1/transport-services')).json();
    assert.equal(services.services.length, 1);

    // N7b: replenishment suggestions only follow the hierarchy. Stock at the
    // minor is below its reorder point, so the zone major is the only source.
    const majorArea = await (await call('POST', '/api/v1/storage-areas', {
      name: 'Pune Store',
    })).json();
    const minorArea = await (await call('POST', '/api/v1/storage-areas', {
      name: 'Nashik Store',
    })).json();
    await call('POST', `/api/v1/storage-areas/${majorArea.id}/hubs`, { hubId: major.id });
    await call('POST', `/api/v1/storage-areas/${minorArea.id}/hubs`, { hubId: minor.id });

    const product = await (await call('POST', '/api/v1/products', {
      sku: 'REPL-1',
      name: 'Replenished part',
      unit: 'each',
      reorderPointUnits: 10,
    })).json();
    assert.equal(product.reorderPointUnits, 10);

    const receive = (hubId, storageAreaId, quantity) =>
      call('POST', '/api/v1/inventory/receipts', {
        hubId,
        storageAreaId,
        productId: product.id,
        quantity,
        mode: 'live',
      });
    assert.equal((await receive(minor.id, minorArea.id, 4)).status, 201);
    assert.equal((await receive(major.id, majorArea.id, 20)).status, 201);

    const suggestions = await (
      await call('GET', `/api/v1/inventory/replenishment-suggestions?hubId=${minor.id}`)
    ).json();
    assert.equal(suggestions.sourceHubId, major.id);
    assert.equal(suggestions.suggestions.length, 1);
    assert.equal(suggestions.suggestions[0].fromHubId, major.id);
    assert.equal(suggestions.suggestions[0].toHubId, minor.id);
    assert.equal(suggestions.suggestions[0].quantity, 6, 'shortfall of 10 against 4 on hand');
    assert.match(suggestions.suggestions[0].basis, /reorder point of 10/);

    // A named service caps one suggestion at its vehicle capacity.
    const capped = await (
      await call(
        'GET',
        `/api/v1/inventory/replenishment-suggestions?hubId=${minor.id}&transportServiceId=${service.id}`,
      )
    ).json();
    assert.equal(capped.capacityUnits, 50);
    assert.equal(capped.suggestions[0].quantity, 6, 'the shortfall is smaller than the vehicle');

    // A major has no legal source of its own; it already serves the zone.
    const majorSuggestions = await (
      await call('GET', `/api/v1/inventory/replenishment-suggestions?hubId=${major.id}`)
    ).json();
    assert.equal(majorSuggestions.reason, 'DESTINATION_IS_MAJOR');
    assert.deepEqual(majorSuggestions.suggestions, []);

    // N7a: a zone boundary is stored unchanged, validated, and refused when it
    // would make a destination belong to two zones.
    const square = {
      type: 'Polygon',
      coordinates: [
        [
          [73, 19],
          [74, 19],
          [74, 21],
          [73, 21],
          [73, 19],
        ],
      ],
    };
    const bounded = await call('PATCH', `/api/v1/network-zones/${west.id}`, {
      boundary: square,
    });
    assert.equal(bounded.status, 200);
    const boundedZone = await bounded.json();
    assert.equal(boundedZone.hasBoundary, true);
    assert.deepEqual(boundedZone.boundary, square);
    // A boundary-only patch must not wipe the rest of the zone (regression:
    // undefined fields were written as null and the hierarchy card lost its name).
    assert.equal(boundedZone.name, 'West');
    assert.equal(boundedZone.maxDeliveryRadiusKm, 200);

    const unclosed = await call('PATCH', `/api/v1/network-zones/${east.id}`, {
      boundary: {
        type: 'Polygon',
        coordinates: [[[80, 20], [81, 20], [81, 21], [80, 21]]],
      },
    });
    assert.equal(unclosed.status, 400);
    assert.equal((await unclosed.json()).error.code, 'INVALID_INPUT');

    const overlapping = await call('POST', '/api/v1/network-zones', {
      name: 'Overlap',
      boundary: {
        type: 'Polygon',
        coordinates: [
          [
            [73.5, 19.5],
            [74.5, 19.5],
            [74.5, 20.5],
            [73.5, 20.5],
            [73.5, 19.5],
          ],
        ],
      },
    });
    assert.equal(overlapping.status, 409);
    assert.equal((await overlapping.json()).error.code, 'ZONE_BOUNDARY_OVERLAP');

    const overviewWithBoundary = await (await call('GET', '/api/v1/network')).json();
    assert.equal(
      overviewWithBoundary.zones.find((zone) => zone.id === west.id).hasBoundary,
      true,
    );

    // A null boundary clears it and brings the nearest-major rule back.
    const cleared = await call('PATCH', `/api/v1/network-zones/${west.id}`, {
      boundary: null,
    });
    assert.equal(cleared.status, 200);
    assert.equal((await cleared.json()).hasBoundary, false);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
      server.closeAllConnections();
    });
    await client.close();
  }
});
