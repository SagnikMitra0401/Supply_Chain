export class HttpError extends Error {
  constructor(status, code, message, { retryAfterSeconds = null } = {}) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.expose = true;
    // Machine-readable counterpart of the Retry-After header. The frontend
    // renders "Try again in N seconds", so a 429 body must carry it too.
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export function invalidCredentials() {
  return new HttpError(401, 'AUTH_INVALID_CREDENTIALS', 'Email or password is incorrect.');
}
