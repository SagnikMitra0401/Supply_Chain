// The list has one narrow date column inside a 300px panel, so it shows a
// compact, unambiguous stamp and keeps the full ISO-ish value in the title and
// the detail panel. Same instant, shorter presentation — no data change.
const TIME_ONLY = new Intl.DateTimeFormat(undefined, {
  hour: '2-digit',
  minute: '2-digit',
});

const DAY_MONTH = new Intl.DateTimeFormat(undefined, {
  day: '2-digit',
  month: 'short',
});

const FULL = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium',
  timeStyle: 'medium',
});

export function isSameDay(left, right) {
  return (
    left.getFullYear() === right.getFullYear() &&
    left.getMonth() === right.getMonth() &&
    left.getDate() === right.getDate()
  );
}

export function formatUpdatedCompact(value, now = new Date()) {
  if (!value) return 'Not recorded';

  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return 'Not recorded';

  if (typeof now === 'string') now = new Date(now);
  const sameDay = Number.isNaN(now?.getTime?.()) ? false : isSameDay(date, now);

  return sameDay ? TIME_ONLY.format(date) : DAY_MONTH.format(date);
}

export function formatUpdatedFull(value) {
  if (!value) return 'Not recorded';

  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return 'Not recorded';

  return FULL.format(date);
}

// The narrow list gives freshness only ~48px, where the full
// "No location reported" sentence would elide into "No l...". A compact age
// token stays informative in that space; the full sentence is in the title and
// the detail panel.
export function formatFreshnessCompact(observedAt, now = Date.now()) {
  if (!observedAt) return '—';

  const observed = new Date(observedAt).getTime();
  if (Number.isNaN(observed)) return '—';

  const minutes = Math.max(0, Math.round((now - observed) / 60000));
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes}m`;

  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h`;

  return `${Math.round(hours / 24)}d`;
}
