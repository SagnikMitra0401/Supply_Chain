import { randomUUID } from 'node:crypto';

const ACCEPTED_CLIENT_ID = /^[A-Za-z0-9._-]{8,128}$/;

export function requestId(req, res, next) {
  const incoming = req.get('x-request-id');
  const id =
    typeof incoming === 'string' && ACCEPTED_CLIENT_ID.test(incoming) ? incoming : randomUUID();
  req.requestId = id;
  res.setHeader('x-request-id', id);
  next();
}
