export function notFound(req, res) {
  res.status(404).json({
    error: {
      code: 'ROUTE_NOT_FOUND',
      message: 'The requested resource was not found.',
      requestId: req.requestId,
    },
  });
}

export function errorHandler(error, req, res, next) {
  if (res.headersSent) {
    next(error);
    return;
  }

  const candidate = error?.status;
  const status =
    Number.isInteger(candidate) && candidate >= 400 && candidate < 600 ? candidate : 500;
  const clientFacing = status < 500;
  const exposed = Boolean(error?.expose) && clientFacing;
  const code = exposed && typeof error.code === 'string' ? error.code : defaultCode(clientFacing);
  const retryAfterSeconds =
    exposed && Number.isInteger(error.retryAfterSeconds) && error.retryAfterSeconds > 0
      ? error.retryAfterSeconds
      : null;

  res.status(status).json({
    error: {
      code,
      message: exposed
        ? error.message
        : clientFacing
          ? 'The request could not be validated.'
          : 'The request could not be processed.',
      ...(retryAfterSeconds === null ? {} : { retryAfterSeconds }),
      requestId: req.requestId,
    },
  });
}

function defaultCode(clientFacing) {
  return clientFacing ? 'INVALID_REQUEST' : 'INTERNAL_ERROR';
}
