import { SESSION_ABSOLUTE_MS } from './sessionPolicy.js';

export const COOKIE_SESSION = 'sc_session';
export const COOKIE_CSRF = 'sc_csrf';

export function parseCookies(header) {
  const cookies = {};
  if (typeof header !== 'string') return cookies;

  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 1) continue;
    const name = part.slice(0, separator).trim();
    const value = part.slice(separator + 1).trim();
    if (!name) continue;
    try {
      cookies[name] = decodeURIComponent(value);
    } catch {
      cookies[name] = value;
    }
  }

  return cookies;
}

export function setSessionCookies(res, config, token, csrfToken) {
  const secure = config.nodeEnv === 'production';
  res.cookie(COOKIE_SESSION, token, {
    httpOnly: true,
    secure,
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_ABSOLUTE_MS,
  });
  setCsrfCookie(res, config, csrfToken);
}

export function setCsrfCookie(res, config, csrfToken) {
  res.cookie(COOKIE_CSRF, csrfToken, {
    httpOnly: false,
    secure: config.nodeEnv === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_ABSOLUTE_MS,
  });
}

export function clearAuthCookies(res, config) {
  const secure = config.nodeEnv === 'production';
  res.clearCookie(COOKIE_SESSION, { httpOnly: true, secure, sameSite: 'lax', path: '/' });
  res.clearCookie(COOKIE_CSRF, { httpOnly: false, secure, sameSite: 'lax', path: '/' });
}
