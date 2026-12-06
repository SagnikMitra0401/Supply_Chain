export const CURSOR_RETENTION_MS = 24 * 60 * 60 * 1000;

export function receivedAtMillis(event) {
  const value = event?.receivedAt;
  const date = value instanceof Date ? value : value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return Date.now();
  return date.getTime();
}
