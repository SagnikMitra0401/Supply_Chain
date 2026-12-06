// A process-wide handle to the realtime gateway, set once by the API entry
// point. Route handlers that revoke a session (logout, active-organization
// switch) call disconnectSessionFor so an open socket does not outlive the
// session it authenticated with. When no gateway exists (tests, a route mounted
// without realtime) this is a no-op rather than a hard dependency.
let gatewayRef = null;

export function setRealtimeGateway(gateway) {
  gatewayRef = gateway ?? null;
  return gatewayRef;
}

export function getRealtimeGateway() {
  return gatewayRef;
}

export function disconnectSessionFor(sessionId) {
  if (!sessionId || !gatewayRef?.disconnectSession) return;
  try {
    gatewayRef.disconnectSession(sessionId);
  } catch {
    // A failed disconnect must never break the HTTP request that revoked the
    // session; the socket will also fail on its next authorization check.
  }
}
