export function toStatusView(result) {
  if (!result) {
    return {
      state: 'checking',
      label: 'Checking',
      detail: 'Waiting for the first response from the API.',
      tone: 'neutral',
    };
  }

  if (!result.reachable) {
    return {
      state: 'unreachable',
      label: 'API unreachable',
      detail:
        result.status === 'timeout'
          ? 'The API did not respond before the request timed out.'
          : 'The API could not be reached from this browser.',
      tone: 'danger',
    };
  }

  if (!result.ready) {
    return {
      state: 'degraded',
      label: 'API up, database unavailable',
      detail:
        'The API answered but its readiness check failed. Durable writes are unavailable until the database recovers.',
      tone: 'warning',
    };
  }

  return {
    state: 'ready',
    label: 'API and database ready',
    detail: 'The API answered and its database readiness check passed.',
    tone: 'positive',
  };
}
