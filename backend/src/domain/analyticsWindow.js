const DAY_MS = 24 * 60 * 60 * 1000;
const formatters = new Map();

function partsFormatter(timeZone) {
  let formatter = formatters.get(timeZone);

  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    formatters.set(timeZone, formatter);
  }

  return formatter;
}

export function zonedParts(date, timeZone) {
  const parts = {};

  for (const part of partsFormatter(timeZone).formatToParts(date)) {
    if (part.type !== 'literal') parts[part.type] = part.value;
  }

  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour),
    minute: Number(parts.minute),
    second: Number(parts.second),
  };
}

// Read the zone-local wall clock, then treat it as UTC: the gap is the zone
// offset for that instant. Whole seconds suffice because IANA offsets are whole
// minutes.
export function zoneOffsetMs(date, timeZone) {
  const parts = zonedParts(date, timeZone);
  const asUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );

  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

export function dayKey({ year, month, day }) {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function keyParts(key) {
  const [year, month, day] = key.split('-').map(Number);
  return { year, month, day };
}

// Calendar arithmetic on day keys: no zone involved, so a DST shift can never
// duplicate or skip a bucket.
export function shiftKey(key, delta) {
  const { year, month, day } = keyParts(key);
  const shifted = new Date(Date.UTC(year, month - 1, day + delta));

  return dayKey({
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  });
}

export function startOfKey(key, timeZone) {
  const { year, month, day } = keyParts(key);
  const utcMidnight = Date.UTC(year, month - 1, day);
  const firstGuess = utcMidnight - zoneOffsetMs(new Date(utcMidnight), timeZone);

  // A second pass settles the offset on the day after a DST transition, where
  // the offset at the UTC guess differs from the offset at local midnight.
  return new Date(utcMidnight - zoneOffsetMs(new Date(firstGuess), timeZone));
}

export function analyticsWindow({ days, timeZone, now = new Date() }) {
  const today = dayKey(zonedParts(now, timeZone));
  const dayKeys = [];

  for (let offset = days - 1; offset >= 0; offset -= 1) {
    dayKeys.push(shiftKey(today, -offset));
  }

  const start = startOfKey(dayKeys[0], timeZone);

  return {
    days,
    timeZone,
    dayKeys,
    start,
    end: now,
    // The indexed scan is widened by a day on either side: a DST transition can
    // move a local midnight by an hour. The returned buckets are filtered to
    // `dayKeys`, so the extra rows never leak into a chart.
    matchFrom: new Date(start.getTime() - DAY_MS),
    matchTo: new Date(now.getTime() + DAY_MS),
  };
}

export function fillThroughputDays(rows, dayKeys) {
  const wanted = new Set(dayKeys);
  const counts = new Map();

  for (const row of rows) {
    const id = row?._id;
    if (!id) continue;

    const key = dayKey({
      year: Number(id.year),
      month: Number(id.month),
      day: Number(id.day),
    });
    const count = Number(row.count);

    if (!wanted.has(key) || !Number.isInteger(count) || count <= 0) continue;
    counts.set(key, (counts.get(key) ?? 0) + count);
  }

  return dayKeys.map((date) => ({ date, count: counts.get(date) ?? 0 }));
}

export function countsByStatus(rows, statuses) {
  const totals = new Map();

  for (const row of rows) {
    const status = row?._id;
    const count = Number(row.count);

    if (!statuses.includes(status) || !Number.isInteger(count) || count <= 0) continue;
    totals.set(status, (totals.get(status) ?? 0) + count);
  }

  return statuses
    .filter((status) => totals.has(status))
    .map((status) => ({ status, count: totals.get(status) }));
}
