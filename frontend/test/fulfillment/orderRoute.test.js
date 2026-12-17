import { describe, expect, it } from 'vitest';
import {
  destinationZoneLabel,
  legRoute,
  networkHubIndex,
  placeLabel,
  queueRoute,
  routePlanChain,
  routePlanNextHop,
  routeSources,
  sourcePlaces,
  zoneBasisLabel,
} from '../../src/fulfillment/orderRoute.js';

const OVERVIEW = {
  zones: [
    {
      id: 'z1',
      name: 'West',
      major: { id: 'h1', name: 'Pune Major' },
      minors: [{ id: 'h2', name: 'Pune Ambient' }],
      satellites: [],
    },
    {
      id: 'z2',
      name: 'Bengal',
      major: { id: 'h3', name: 'Kolkata Major' },
      minors: [],
      satellites: [{ id: 'h4', name: 'Howrah Satellite' }],
    },
  ],
  unassigned: [{ id: 'h5', name: 'Loose Hub' }],
};

describe('order route labels', () => {
  it('names a hub with its zone', () => {
    expect(placeLabel({ name: 'Pune Ambient', zoneName: 'West' })).toBe('Pune Ambient (West)');
    expect(placeLabel({ name: 'Loose Hub' })).toBe('Loose Hub');
    expect(placeLabel(null)).toBeNull();
  });

  it('reads zone names from the network overview grouping', () => {
    const index = networkHubIndex(OVERVIEW);
    expect(index.get('h1').zoneName).toBe('West');
    expect(index.get('h2').zoneName).toBe('West');
    expect(index.get('h4').zoneName).toBe('Bengal');
    expect(index.get('h5').zoneName).toBeNull();
    // A missing hub is not invented, so the caller can say so.
    expect(index.get('missing')).toBeUndefined();
    expect(networkHubIndex(null).size).toBe(0);
  });

  it('keeps a hub name when the network request failed', () => {
    const index = networkHubIndex(null, [{ id: 'h9', name: 'Pune Major' }]);
    expect(index.get('h9')).toMatchObject({ name: 'Pune Major', zoneName: null });
    expect(queueRoute({ allocations: [{ hubId: 'h9', status: 'reserved' }] }, index)).toBe(
      'Pune Major',
    );
    // The overview wins when both lists know the hub.
    const merged = networkHubIndex(OVERVIEW, [{ id: 'h2', name: 'Stale name' }]);
    expect(merged.get('h2').name).toBe('Pune Ambient');
  });

  it('says a hub is missing instead of dropping the source', () => {
    const index = networkHubIndex(OVERVIEW);
    expect(queueRoute({ allocations: [{ hubId: 'gone', status: 'reserved' }] }, index)).toBe(
      'Hub not in the network',
    );
  });

  it('lists source hubs without repeats and skips cancelled allocations', () => {
    const index = networkHubIndex(OVERVIEW);
    const labels = sourcePlaces(
      [
        { hubId: 'h2', status: 'reserved' },
        { hubId: 'h2', status: 'dispatched' },
        { hubId: 'h3', status: 'reserved' },
        { hubId: 'h5', status: 'cancelled' },
      ],
      index,
    );
    expect(labels).toEqual(['Pune Ambient (West)', 'Kolkata Major (Bengal)']);
  });

  it('reads one hub in full and counts the rest before any leg exists', () => {
    const index = networkHubIndex(OVERVIEW);
    expect(queueRoute({ allocations: [] }, index)).toBe('Not allocated yet');
    expect(queueRoute({ allocations: [{ hubId: 'h5', status: 'cancelled' }] }, index)).toBe(
      'Not allocated yet',
    );
    expect(queueRoute({ allocations: [{ hubId: 'h2', status: 'reserved' }] }, index)).toBe(
      'Pune Ambient (West)',
    );
    expect(
      queueRoute(
        {
          allocations: [
            { hubId: 'h2', status: 'reserved' },
            { hubId: 'h3', status: 'reserved' },
            { hubId: 'h4', status: 'reserved' },
          ],
        },
        index,
      ),
    ).toBe('Pune Ambient (West) +2 hubs');
  });

  it('reads the open leg as where the order is now', () => {
    const index = networkHubIndex(OVERVIEW);
    const transfer = { id: 't1', kind: 'transfer', status: 'in_transit', fromHubId: 'h1', toHubId: 'h2' };
    expect(queueRoute({ status: 'fulfilled', shipments: [transfer] }, index)).toBe(
      'Pune Major (West) → Pune Ambient (West)',
    );

    const delivery = { id: 'd1', kind: 'delivery', status: 'created', fromHubId: 'h2', toHubId: null };
    expect(
      queueRoute({ status: 'fulfilled', shipments: [{ ...transfer, status: 'delivered' }, delivery] }, index),
    ).toBe('Pune Ambient (West) → customer');

    expect(
      queueRoute(
        {
          status: 'fulfilled',
          shipments: [
            { ...delivery, id: 'd1' },
            { ...delivery, id: 'd2' },
          ],
        },
        index,
      ),
    ).toBe('Pune Ambient (West) → customer +1 leg');

    expect(
      queueRoute({ status: 'fulfilled', shipments: [{ ...delivery, status: 'delivered' }] }, index),
    ).toBe('Delivered to customer');
    expect(queueRoute({ status: 'cancelled', shipments: [transfer] }, index)).toBe('Cancelled');
  });

  it('never drops a leg whose hub is missing', () => {
    const index = networkHubIndex(OVERVIEW);
    expect(
      queueRoute(
        { shipments: [{ id: 'x', status: 'created', fromHubId: 'gone', toHubId: 'h2' }] },
        index,
      ),
    ).toBe('Hub not in the network → Pune Ambient (West)');
  });

  it('reads a leg as origin to destination', () => {
    const index = networkHubIndex(OVERVIEW);
    expect(legRoute({ fromHubId: 'h2', toHubId: 'h3' }, index)).toBe(
      'Pune Ambient (West) → Kolkata Major (Bengal)',
    );
    expect(legRoute({ fromHubId: 'h2' }, index)).toBe('Pune Ambient (West) → customer');
    expect(legRoute({ fromHubId: 'gone', fromHub: { name: 'Old hub' } }, index)).toBe(
      'Old hub → customer',
    );
  });

  it('reads journey sources with their role', () => {
    expect(
      routeSources({
        sources: [
          { name: 'Pune Ambient', zoneName: 'West', role: 'minor' },
          { name: 'Loose Hub', role: null },
        ],
      }),
    ).toEqual(['Pune Ambient (West) · minor', 'Loose Hub']);
    expect(routeSources(null)).toEqual([]);
  });

  it('states the destination zone and its major', () => {
    expect(destinationZoneLabel(null)).toBe('No zone covers the destination');
    expect(destinationZoneLabel({ name: 'West', majorHub: null })).toBe('West · no major hub set');
    expect(destinationZoneLabel({ name: 'West', majorHub: { name: 'Pune Major' } })).toBe(
      'West · major Pune Major',
    );
  });

  it('reads the planned chain once per place and ends at the customer', () => {
    const hops = [
      {
        status: 'planned',
        quantity: 10,
        fromHub: { name: 'Coimbatore Minor', zoneName: 'Tamil Nadu' },
        toHub: { name: 'Chennai Major', zoneName: 'Tamil Nadu' },
      },
      {
        status: 'planned',
        quantity: 10,
        fromHub: { name: 'Chennai Major', zoneName: 'Tamil Nadu' },
        toHub: { name: 'Kolkata Major', zoneName: 'West Bengal' },
      },
      {
        status: 'planned',
        quantity: 10,
        fromHub: { name: 'Kolkata Major', zoneName: 'West Bengal' },
        toHub: { name: 'Durgapur Minor', zoneName: 'West Bengal' },
      },
      {
        status: 'planned',
        quantity: 10,
        fromHub: { name: 'Durgapur Minor', zoneName: 'West Bengal' },
        toHub: null,
      },
    ];

    expect(routePlanChain(hops)).toEqual([
      'Coimbatore Minor (Tamil Nadu)',
      'Chennai Major (Tamil Nadu)',
      'Kolkata Major (West Bengal)',
      'Durgapur Minor (West Bengal)',
      'customer',
    ]);
    expect(routePlanChain([])).toEqual([]);
  });

  it('names the open hop and says when every hop is complete', () => {
    const hops = [
      {
        status: 'received',
        quantity: 4,
        fromHub: { name: 'Coimbatore Minor', zoneName: 'Tamil Nadu' },
        toHub: { name: 'Chennai Major', zoneName: 'Tamil Nadu' },
      },
      {
        status: 'active',
        quantity: 4,
        fromHub: { name: 'Chennai Major', zoneName: 'Tamil Nadu' },
        toHub: null,
      },
    ];

    expect(routePlanNextHop(hops)).toBe(
      'Chennai Major (Tamil Nadu) → customer · active · 4 units',
    );
    expect(routePlanNextHop([{ ...hops[0], status: 'delivered' }])).toBe('Every hop is complete.');
    expect(routePlanNextHop([])).toBe('Every hop is complete.');
  });

  it('names the rule that picked the destination zone', () => {
    expect(zoneBasisLabel('boundary')).toBe('from the zone boundary');
    expect(zoneBasisLabel('nearestMajor')).toBe('nearest major hub');
    expect(zoneBasisLabel(null)).toBeNull();
  });
});
