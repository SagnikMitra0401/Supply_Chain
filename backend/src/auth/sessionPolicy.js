export const SESSION_IDLE_MS = 7 * 24 * 60 * 60 * 1000;
export const SESSION_ABSOLUTE_MS = 30 * 24 * 60 * 60 * 1000;
export const SESSION_TOUCH_INTERVAL_MS = 60 * 1000;

export function isSessionExpired(session, now = Date.now()) {
  return session.expiresAt.getTime() <= now || session.absoluteExpiresAt.getTime() <= now;
}
