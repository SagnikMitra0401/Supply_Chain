import { statusMeta } from './markers.js';

const DEFAULT_RADIUS = 24;

function defaultProject(point) {
  return [point[0], point[1]];
}

// Groups shipments that land within `radius` screen pixels of a cluster's
// centroid. The projection is supplied by the map so the grouping is done in
// pixels: at a country-wide view a whole city collapses into one badge instead
// of stacking near-identical dots on top of each other.
export function clusterShipments(
  shipments = [],
  { project = defaultProject, radius = DEFAULT_RADIUS } = {},
) {
  const groups = [];

  for (const shipment of shipments) {
    const point = shipment?.currentLocation?.point;
    if (!Array.isArray(point) || point.length !== 2) continue;

    const [x, y] = project(point);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;

    let group = null;
    let nearest = radius * radius;

    for (const candidate of groups) {
      const dx = candidate.x - x;
      const dy = candidate.y - y;
      const distance = dx * dx + dy * dy;
      if (distance <= nearest) {
        nearest = distance;
        group = candidate;
      }
    }

    if (!group) {
      group = { x, y, entries: [] };
      groups.push(group);
    }

    group.entries.push({ shipment, x, y });
    group.x = average(group.entries, 'x');
    group.y = average(group.entries, 'y');
  }

  return groups.map((group) => {
    const members = group.entries.map((entry) => entry.shipment);

    return {
      id: members.map((member) => member.id).join('|'),
      x: group.x,
      y: group.y,
      count: members.length,
      members,
      breakdown: clusterBreakdown(members),
      spread: groupSpread(group.entries),
      simulated: members.every((member) => member.mode === 'simulation'),
    };
  });
}

export function clusterBreakdown(members = []) {
  const counts = new Map();

  for (const member of members) {
    counts.set(member.status, (counts.get(member.status) ?? 0) + 1);
  }

  return [...counts.entries()]
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
    .map(([status, count]) => ({
      status,
      count,
      label: statusMeta(status).label,
      tone: statusMeta(status).tone,
    }));
}

// Donut cluster: ring segments split by status, so a badge says "7 shipments,
// mostly delayed" without opening anything. Colours stay in CSS; the gradient
// references the tone variables instead of repeating hex values here.
export function donutBackground(breakdown = []) {
  const total = breakdown.reduce((sum, entry) => sum + entry.count, 0);
  if (total === 0) return 'var(--border-subtle)';

  let cursor = 0;
  const stops = breakdown.map((entry) => {
    const start = cursor;
    cursor += entry.count / total;
    return `var(--status-${entry.tone}) ${(start * 100).toFixed(2)}% ${(cursor * 100).toFixed(2)}%`;
  });

  return `conic-gradient(from -90deg, ${stops.join(', ')})`;
}

export function clusterDiameter(count, { min = 28, max = 48 } = {}) {
  const scaled = min + Math.sqrt(Math.max(1, count)) * 4;
  return Math.round(Math.min(max, Math.max(min, scaled)));
}

export function clusterSummary(breakdown = []) {
  return breakdown.map((entry) => `${entry.count} ${entry.label.toLowerCase()}`).join(' · ');
}

export function clusterCenter(cluster) {
  const points = cluster.members.map((member) => member.currentLocation.point);
  const longitude = points.reduce((sum, point) => sum + point[0], 0) / points.length;
  const latitude = points.reduce((sum, point) => sum + point[1], 0) / points.length;
  return [longitude, latitude];
}

function average(entries, key) {
  return entries.reduce((sum, entry) => sum + entry[key], 0) / entries.length;
}

function groupSpread(entries) {
  let spread = 0;

  for (let outer = 0; outer < entries.length; outer += 1) {
    for (let inner = outer + 1; inner < entries.length; inner += 1) {
      const dx = entries[outer].x - entries[inner].x;
      const dy = entries[outer].y - entries[inner].y;
      spread = Math.max(spread, Math.hypot(dx, dy));
    }
  }

  return Math.round(spread);
}
