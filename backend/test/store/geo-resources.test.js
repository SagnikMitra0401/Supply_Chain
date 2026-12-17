import test from 'node:test';
import assert from 'node:assert/strict';
import { MongoClient, ObjectId } from 'mongodb';
import { ensureIndexes } from '../../src/db/indexes.js';
import { createCarrierStore } from '../../src/store/carriers.js';
import { createHubStore } from '../../src/store/hubs.js';
import { createShipmentStore } from '../../src/store/shipments.js';
import { testDatabase, resetTestDatabase } from '../../testkit/testDatabase.js';

const MONGODB_URI = process.env.MONGODB_URI;
const SKIP = MONGODB_URI ? false : 'MONGODB_URI is not set';

const KOLKATA = { type: 'Point', coordinates: [88.3639, 22.5726] };
const MUMBAI = { type: 'Point', coordinates: [72.8777, 19.076] };

test('shipment, carrier and hub persistence', { skip: SKIP }, async (t) => {
  const { uri, name } = testDatabase(MONGODB_URI);
  assert.ok(name.endsWith('_test'), 'refusing to run destructive tests on a non-test database');

  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 4000 });
  await client.connect();
  const db = client.db();
  await resetTestDatabase(db);
  await ensureIndexes(db);

  const orgA = new ObjectId();
  const orgB = new ObjectId();
  const carriers = createCarrierStore(db);
  const hubs = createHubStore(db);
  const shipments = createShipmentStore(db);

  const baseShipment = {
    reference: 'AB-12',
    mode: 'live',
    origin: { point: KOLKATA, label: 'Kolkata DC' },
    destination: { point: MUMBAI },
  };

  try {
    let carrier;

    await t.test('creates a carrier with a manual integration by default', async () => {
      carrier = await carriers.create({
        organizationId: orgA,
        input: { name: 'Northwind Freight' },
      });

      assert.equal(carrier.name, 'Northwind Freight');
      assert.equal(carrier.integrationType, 'manual');
      assert.equal(carrier.integrationStatus, 'not_configured');
      assert.equal(String(carrier.organizationId), String(orgA));
    });

    await t.test('rejects a carrier without a usable name', async () => {
      await assert.rejects(
        carriers.create({ organizationId: orgA, input: { name: '   ' } }),
        (error) => error.status === 400 && error.code === 'INVALID_INPUT',
      );
    });

    await t.test('creates a hub with the validated location', async () => {
      const hub = await hubs.create({
        organizationId: orgA,
        input: { name: 'Kolkata DC', location: KOLKATA },
      });

      assert.deepEqual(hub.location, KOLKATA);
      assert.equal(hub.status, 'active');
    });

    await t.test('rejects a hub with an invalid location', async () => {
      await assert.rejects(
        hubs.create({
          organizationId: orgA,
          input: { name: 'Bad hub', location: { type: 'Point', coordinates: [200, 95] } },
        }),
        /longitude must be between/,
      );
    });

    await t.test('creates a shipment with no fabricated current location', async () => {
      const shipment = await shipments.create({
        organizationId: orgA,
        input: { ...baseShipment, carrierId: carrier._id },
      });

      assert.equal(shipment.status, 'created');
      assert.equal(shipment.referenceNormalized, 'AB-12');
      assert.equal(shipment.currentLocation, null);
      assert.equal(shipment.locationType, 'unknown');
      assert.deepEqual(shipment.origin, baseShipment.origin);
      assert.equal(String(shipment.carrierId), String(carrier._id));
      assert.equal(shipment.lastEventSequence, 1);
    });

    await t.test('rejects a duplicate reference in the same organization and mode', async () => {
      await assert.rejects(
        shipments.create({ organizationId: orgA, input: baseShipment }),
        (error) => error.status === 409 && error.code === 'SHIPMENT_REFERENCE_TAKEN',
      );
    });

    await t.test('treats case and whitespace variants as the same reference', async () => {
      await assert.rejects(
        shipments.create({
          organizationId: orgA,
          input: { ...baseShipment, reference: '  ab-12  ' },
        }),
        (error) => error.code === 'SHIPMENT_REFERENCE_TAKEN',
      );
    });

    await t.test('allows the same reference in simulation mode', async () => {
      const simulated = await shipments.create({
        organizationId: orgA,
        input: { ...baseShipment, mode: 'simulation' },
      });

      assert.equal(simulated.mode, 'simulation');
      assert.equal(simulated.referenceNormalized, 'AB-12');
    });

    await t.test('rejects a carrier that belongs to another organization', async () => {
      const foreignCarrier = await carriers.create({
        organizationId: new ObjectId(),
        input: { name: 'Contoso Carrier' },
      });

      await assert.rejects(
        shipments.create({
          organizationId: orgA,
          input: { ...baseShipment, reference: 'AB-40', carrierId: foreignCarrier._id },
        }),
        (error) => error.status === 404 && error.code === 'CARRIER_NOT_FOUND',
      );

      assert.equal(
        await shipments.findByReference({
          organizationId: orgA,
          mode: 'live',
          reference: 'AB-40',
        }),
        null,
        'a rejected creation must not persist the shipment',
      );
    });

    await t.test('rejects a carrier identifier that does not exist', async () => {
      await assert.rejects(
        shipments.create({
          organizationId: orgA,
          input: { ...baseShipment, reference: 'AB-41', carrierId: new ObjectId() },
        }),
        (error) => error.status === 404 && error.code === 'CARRIER_NOT_FOUND',
      );
    });

    await t.test('allows the same reference in another organization', async () => {
      const other = await shipments.create({ organizationId: orgB, input: baseShipment });

      assert.equal(String(other.organizationId), String(orgB));
    });

    await t.test('scopes shipment reads to the organization', async () => {
      const live = await shipments.findByReference({
        organizationId: orgA,
        mode: 'live',
        reference: 'ab-12',
      });
      assert.ok(live, 'expected the live shipment for the owning organization');
      assert.equal(String(live.organizationId), String(orgA));

      const otherLive = await shipments.findByReference({
        organizationId: orgB,
        mode: 'live',
        reference: 'AB-12',
      });
      assert.equal(String(otherLive.organizationId), String(orgB));

      assert.equal(await shipments.findById({ organizationId: orgB, shipmentId: live._id }), null);
      assert.equal(
        await shipments.findById({ organizationId: orgA, shipmentId: otherLive._id }),
        null,
      );
    });

    await t.test('declares the unique normalized reference index', async () => {
      const indexes = await db.collection('shipments').indexes();
      const referenceIndex = indexes.find((index) => index.key.referenceNormalized === 1);

      assert.ok(referenceIndex, 'expected a referenceNormalized index');
      assert.equal(referenceIndex.unique, true);
      assert.equal(referenceIndex.key.organizationId, 1);
      assert.equal(referenceIndex.key.mode, 1);

      assert.ok(
        indexes.some((index) => Object.keys(index.key).join() === 'currentLocation'),
        'expected a geospatial index on currentLocation',
      );

      const eventIndexes = await db.collection('trackingEvents').indexes();
      assert.ok(
        eventIndexes.some(
          (index) => index.unique && Object.keys(index.key).join() === 'organizationId,eventId',
        ),
        'expected a unique event ID index',
      );
      assert.ok(
        eventIndexes.some(
          (index) =>
            index.unique && Object.keys(index.key).join() === 'organizationId,shipmentId,sequence',
        ),
        'expected a unique per-shipment sequence index',
      );

      const auditIndexes = await db.collection('auditLogs').indexes();
      assert.ok(
        auditIndexes.some(
          (index) =>
            Object.keys(index.key).join() === 'organizationId,resourceType,resourceId,occurredAt',
        ),
        'expected an audit lookup index',
      );
    });

    await t.test('lists carriers and hubs per organization', async () => {
      await carriers.create({ organizationId: orgB, input: { name: 'Contoso Freight' } });

      const carriersA = await carriers.list({ organizationId: orgA });
      const carriersB = await carriers.list({ organizationId: orgB });
      const hubsA = await hubs.list({ organizationId: orgA });
      const hubsB = await hubs.list({ organizationId: orgB });

      assert.deepEqual(
        carriersA.map((entry) => entry.name),
        ['Northwind Freight'],
      );
      assert.deepEqual(
        carriersB.map((entry) => entry.name),
        ['Contoso Freight'],
      );
      assert.deepEqual(
        hubsA.map((entry) => entry.name),
        ['Kolkata DC'],
      );
      assert.deepEqual(hubsB, []);
    });
  } finally {
    await resetTestDatabase(db);
    await client.close();
  }
});
