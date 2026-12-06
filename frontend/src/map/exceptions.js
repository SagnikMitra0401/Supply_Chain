const EXCEPTION_STATE_LABELS = Object.freeze({
  open: 'Open',
  acknowledged: 'Acknowledged',
  resolved: 'Resolved',
});

// Status tones, not new colours: the panel reuses --status-exception,
// --status-delayed and --status-delivered through the existing chip rules.
const EXCEPTION_STATE_TONES = Object.freeze({
  open: 'exception',
  acknowledged: 'delayed',
  resolved: 'delivered',
});

export function exceptionStateLabel(state) {
  return EXCEPTION_STATE_LABELS[state] ?? 'Unknown';
}

export function exceptionTone(state) {
  return EXCEPTION_STATE_TONES[state] ?? 'exception';
}

// `until` is the resolved time for a closed record, so the duration reads as a
// finished span ("was open 3 h") instead of an ongoing one. A resolved record
// must never claim it is still open.
export function exceptionAgeLabel(openedAt, until = null, now = Date.now()) {
  if (!openedAt) return 'age not recorded';

  const opened = new Date(openedAt).getTime();
  if (Number.isNaN(opened)) return 'age not recorded';

  const closed = until ? new Date(until).getTime() : null;
  const end = Number.isFinite(closed) ? closed : now;
  const prefix = Number.isFinite(closed) ? 'was open' : 'open';

  const minutes = Math.max(0, Math.round((end - opened) / 60000));
  if (minutes < 1) return `${prefix} under a minute`;
  if (minutes < 60) return `${prefix} ${minutes} min`;

  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${prefix} ${hours} h`;

  return `${prefix} ${Math.round(hours / 24)} d`;
}
