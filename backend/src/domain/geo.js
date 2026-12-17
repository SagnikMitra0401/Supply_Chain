import { ValidationError } from './validation.js';

export function parsePoint(value, field) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ValidationError(`${field} must be a GeoJSON Point.`);
  }
  if (value.type !== 'Point') {
    throw new ValidationError(`${field} must be a GeoJSON Point.`);
  }

  const coordinates = value.coordinates;
  if (!Array.isArray(coordinates) || coordinates.length !== 2) {
    throw new ValidationError(`${field} must have exactly two coordinates.`);
  }

  const [longitude, latitude] = coordinates;
  if (typeof longitude !== 'number' || !Number.isFinite(longitude)) {
    throw new ValidationError(`${field} longitude must be a number.`);
  }
  if (typeof latitude !== 'number' || !Number.isFinite(latitude)) {
    throw new ValidationError(`${field} latitude must be a number.`);
  }
  if (longitude < -180 || longitude > 180) {
    throw new ValidationError(`${field} longitude must be between -180 and 180.`);
  }
  if (latitude < -90 || latitude > 90) {
    throw new ValidationError(`${field} latitude must be between -90 and 90.`);
  }

  return { type: 'Point', coordinates: [longitude, latitude] };
}

// ADR 0020 / workstream N7a: a zone boundary is one GeoJSON Polygon ring in
// longitude/latitude order. Holes are refused because a zone is a single
// contiguous region; the API stores and returns the ring unchanged.
export function parsePolygon(value, field) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ValidationError(`${field} must be a GeoJSON Polygon.`);
  }
  if (value.type !== 'Polygon') {
    throw new ValidationError(`${field} must be a GeoJSON Polygon.`);
  }

  const rings = value.coordinates;
  if (!Array.isArray(rings) || rings.length !== 1) {
    throw new ValidationError(`${field} must have exactly one ring (no holes).`);
  }

  const ring = rings[0];
  if (!Array.isArray(ring) || ring.length < 4) {
    throw new ValidationError(`${field} must have at least four positions.`);
  }

  const positions = ring.map((position, index) => parsePosition(position, `${field}[${index}]`));
  const first = positions[0];
  const last = positions[positions.length - 1];
  if (first[0] !== last[0] || first[1] !== last[1]) {
    throw new ValidationError(`${field} must be a closed ring: the first position equals the last.`);
  }

  if (ringCrossesItself(positions)) {
    throw new ValidationError(`${field} must not cross itself.`);
  }

  return { type: 'Polygon', coordinates: [positions] };
}

function parsePosition(value, field) {
  if (!Array.isArray(value) || value.length !== 2) {
    throw new ValidationError(`${field} must have exactly two coordinates.`);
  }
  const [longitude, latitude] = value;
  if (typeof longitude !== 'number' || !Number.isFinite(longitude)) {
    throw new ValidationError(`${field} longitude must be a number.`);
  }
  if (typeof latitude !== 'number' || !Number.isFinite(latitude)) {
    throw new ValidationError(`${field} latitude must be a number.`);
  }
  if (longitude < -180 || longitude > 180) {
    throw new ValidationError(`${field} longitude must be between -180 and 180.`);
  }
  if (latitude < -90 || latitude > 90) {
    throw new ValidationError(`${field} latitude must be between -90 and 90.`);
  }
  return [longitude, latitude];
}

// A point on the ring counts as inside: the zone boundary is a promise, and a
// destination exactly on it must still get a zone. The caller refuses
// overlapping boundaries, so at most one zone can claim a point.
export function pointInRing(point, ring) {
  const coordinates = point?.coordinates ?? point;
  if (!Array.isArray(coordinates) || coordinates.length !== 2) return false;
  if (!Array.isArray(ring) || ring.length < 4) return false;

  const [x, y] = coordinates;
  let inside = false;
  for (let i = 0, j = ring.length - 2; i < ring.length - 1; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (pointOnSegment([x, y], [xi, yi], [xj, yj])) return true;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

// Two written boundaries may not share any area, edge or point: if they did, a
// destination on the overlap would have two zones and the plan would be
// ambiguous (ADR 0020 §6).
export function polygonsIntersect(left, right) {
  const a = left?.coordinates?.[0];
  const b = right?.coordinates?.[0];
  if (!Array.isArray(a) || !Array.isArray(b)) return false;

  for (const position of a) {
    if (pointInRing(position, b)) return true;
  }
  for (const position of b) {
    if (pointInRing(position, a)) return true;
  }

  const aEdges = edgesOf(a);
  const bEdges = edgesOf(b);
  for (const [a1, a2] of aEdges) {
    for (const [b1, b2] of bEdges) {
      if (segmentsIntersect(a1, a2, b1, b2)) return true;
    }
  }
  return false;
}

function ringCrossesItself(ring) {
  const edges = edgesOf(ring);
  for (let i = 0; i < edges.length; i += 1) {
    for (let j = i + 1; j < edges.length; j += 1) {
      if (j === i + 1) continue;
      if (i === 0 && j === edges.length - 1) continue;
      if (segmentsIntersect(edges[i][0], edges[i][1], edges[j][0], edges[j][1])) return true;
    }
  }
  return false;
}

function edgesOf(ring) {
  const edges = [];
  for (let index = 0; index < ring.length - 1; index += 1) {
    edges.push([ring[index], ring[index + 1]]);
  }
  return edges;
}

function orientation(a, b, c) {
  const value = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  if (Math.abs(value) < Number.EPSILON) return 0;
  return value > 0 ? 1 : -1;
}

function withinBounds(point, a, b) {
  return (
    point[0] >= Math.min(a[0], b[0]) &&
    point[0] <= Math.max(a[0], b[0]) &&
    point[1] >= Math.min(a[1], b[1]) &&
    point[1] <= Math.max(a[1], b[1])
  );
}

function pointOnSegment(point, a, b) {
  return orientation(a, b, point) === 0 && withinBounds(point, a, b);
}

function segmentsIntersect(a, b, c, d) {
  const first = orientation(a, b, c);
  const second = orientation(a, b, d);
  const third = orientation(c, d, a);
  const fourth = orientation(c, d, b);

  if (first !== second && third !== fourth) return true;
  if (first === 0 && pointOnSegment(c, a, b)) return true;
  if (second === 0 && pointOnSegment(d, a, b)) return true;
  if (third === 0 && pointOnSegment(a, c, d)) return true;
  if (fourth === 0 && pointOnSegment(b, c, d)) return true;
  return false;
}
