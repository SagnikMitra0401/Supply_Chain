export class HttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.expose = true;
  }
}

export function invalidCredentials() {
  return new HttpError(401, 'AUTH_INVALID_CREDENTIALS', 'Email or password is incorrect.');
}
