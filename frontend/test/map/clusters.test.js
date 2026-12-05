import { describe, expect, it } from 'vitest';
import {
  clusterBreakdown,
  clusterCenter,
  clusterDiameter,
  clusterShipments,
  donutBackground,
} from '../../src/map/clusters.js';

const KOLKATA = [88.3639, 22.5726];
const MUMBAI = [72.8777, 19.076];

// 10 screen pixels per degree keeps the arithmetic easy to follow.
function project(point) {
  return [point[0] * 10, point[1] * 10];
}

function shipment(id, point, status = 'in_transit', mode = 'live') {
  return { id, reference: id, status, mode, currentLocation: { point } };
}

describe('cluster shipments', () => {
  it('collapses shipments that leave the same city into one badge', () => {
    const clusters = clusterShipments(
      [
        shipment('a', KOLKATA),
        shipment('b', KOLKATA),
        shipment('c', KOLKATA),
        shipment('d', MUMBAI),
      ],
      { project, radius: 24 },
    );

    expect(clusters).toHaveLength(2);

    const kolkata = clusters.find((cluster) => cluster.count === 3);
    expect(kolkata.members.map((member) => member.id)).toEqual(['a', 'b', 'c']);
    expect(kolkata.spread).toBe(0);
    expect(kolkata.simulated).toBe(false);

    const mumbai = clusters.find((cluster) => cluster.count === 1);
    expect(mumbai.members[0].id).toBe('d');
  });

  it('keeps points further apart than the radius separate', () => {
    const clusters = clusterShipments([shipment('a', KOLKATA), shipment('b', MUMBAI)], {
      project,
      radius: 24,
    });

    expect(clusters.map((cluster) => cluster.count)).toEqual([1, 1]);
  });

  it('skips shipments without a plottable current location', () => {
    const clusters = clusterShipments(
      [
        { id: 'a', status: 'created', currentLocation: null },
        shipment('b', KOLKATA, 'created'),
        { id: 'c', status: 'created', currentLocation: { point: [Number.NaN, 22] } },
      ],
      { project, radius: 24 },
    );

    expect(clusters).toHaveLength(1);
    expect(clusters[0].members.map((member) => member.id)).toEqual(['b']);
  });

  it('reports a cluster as simulated only when every member is simulated', () => {
    const [mixed] = clusterShipments(
      [
        shipment('a', KOLKATA, 'in_transit', 'live'),
        shipment('b', KOLKATA, 'delayed', 'simulation'),
      ],
      { project, radius: 24 },
    );
    const [simulated] = clusterShipments(
      [
        shipment('a', KOLKATA, 'in_transit', 'simulation'),
        shipment('b', KOLKATA, 'delayed', 'simulation'),
      ],
      { project, radius: 24 },
    );

    expect(mixed.simulated).toBe(false);
    expect(simulated.simulated).toBe(true);
  });
});

describe('cluster breakdown and rings', () => {
  it('counts members per status, largest first, with labels and status tones', () => {
    const breakdown = clusterBreakdown([
      shipment('a', KOLKATA, 'delayed'),
      shipment('b', KOLKATA, 'in_transit'),
      shipment('c', KOLKATA, 'delayed'),
    ]);

    expect(breakdown).toEqual([
      { status: 'delayed', count: 2, label: 'Delayed', tone: 'delayed' },
      { status: 'in_transit', count: 1, label: 'In transit', tone: 'in-transit' },
    ]);
  });

  it('draws a donut ring that covers the full circle', () => {
    const ring = donutBackground(
      clusterBreakdown([shipment('a', KOLKATA, 'delayed'), shipment('b', KOLKATA, 'in_transit')]),
    );

    expect(ring.startsWith('conic-gradient(from -90deg, ')).toBe(true);
    expect(ring).toContain('var(--status-delayed) 0.00% 50.00%');
    expect(ring).toContain('var(--status-in-transit) 50.00% 100.00%');
  });

  it('falls back to a token when nothing is inside', () => {
    expect(donutBackground([])).toBe('var(--border-subtle)');
    expect(clusterBreakdown([])).toEqual([]);
  });

  it('grows the badge with the count and stops at the cap', () => {
    expect(clusterDiameter(1)).toBeLessThan(clusterDiameter(4));
    expect(clusterDiameter(4)).toBeLessThan(clusterDiameter(9));
    expect(clusterDiameter(400)).toBe(48);
    expect(clusterDiameter(400, { max: 40 })).toBe(40);
  });

  it('puts the badge at the average of its members', () => {
    const [cluster] = clusterShipments([shipment('a', [88, 22]), shipment('b', [90, 24])], {
      project,
      radius: 100,
    });

    expect(clusterCenter(cluster)).toEqual([89, 23]);
  });
});
