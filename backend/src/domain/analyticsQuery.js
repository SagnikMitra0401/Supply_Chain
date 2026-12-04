import { MODES } from './shipments.js';
import { ValidationError, parseEnum, parseOptionalId } from './validation.js';

export const RANGE_LIMITS = Object.freeze({ minDays: 1, maxDays: 90 });
export const DEFAULT_OVERVIEW_DAYS = 7;
export const DEFAULT_THROUGHPUT_DAYS = 14;
const TIME_ZONE_MAX_LENGTH = 64;

export function parseAnalyticsQuery(query = {}, { defaultDays = DEFAULT_OVERVIEW_DAYS } = {}) {
  const rawMode = query.mode;
  const mode = rawMode === undefined || rawMode === '' ? 'live' : parseEnum(rawMode, MODES, 'mode');

  return {
    mode,
    days: parseDays(query.days, defaultDays),
    timeZone: parseTimeZone(query.timezone ?? query.timeZone),
    carrierId: parseOptionalId(query.carrierId, 'carrierId'),
  };
}

function parseDays(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;

  const days = Number(value);
  if (!Number.isInteger(days) || days < RANGE_LIMITS.minDays || days > RANGE_LIMITS.maxDays) {
    throw new ValidationError(
      `days must be an integer between ${RANGE_LIMITS.minDays} and ${RANGE_LIMITS.maxDays}.`,
    );
  }

  return days;
}

export function parseTimeZone(value) {
  if (value === undefined || value === null || value === '') return 'UTC';

  if (typeof value !== 'string' || value.length > TIME_ZONE_MAX_LENGTH) {
    throw new ValidationError('timezone must be an IANA time zone name.');
  }

  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value }).format();
  } catch {
    throw new ValidationError('timezone must be an IANA time zone name.');
  }

  return value;
}
