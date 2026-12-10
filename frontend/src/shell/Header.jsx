import { useEffect, useState } from 'react';
import { canSwitchOrganization } from '../session/organizationSwitch.js';

const POLL_SECONDS = 15;
const PUSH_POLL_TEXT = `poll ${POLL_SECONDS}s`;

// The freshness labels are time-based, so the header re-renders on a slow tick
// instead of freezing the "synced 4s ago" text at first paint.
function useClock(intervalMs = 5000) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);

  return now;
}

function elapsedLabel(at, now) {
  if (!at) return 'no sync yet';

  const seconds = Math.max(0, Math.round((now - at) / 1000));
  if (seconds < 10) return 'just now';
  if (seconds < 60) return `${seconds}s ago`;

  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;

  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;

  return `${Math.round(hours / 24)}d ago`;
}

function initials(email) {
  const name = String(email ?? '').split('@')[0] ?? '';
  const parts = name.split(/[._-]+/).filter(Boolean);
  const letters = parts.length > 1 ? parts[0][0] + parts[1][0] : name.slice(0, 2);
  return (letters || '?').toUpperCase();
}

// The workspace can show simulated rows in two modes: simulation only, or the
// combined "all modes" view. Both need the persistent flag; live does not
// (DESIGN_SYSTEM §3.7, MAP_UX §5).
export function simulationFlag(mode) {
  if (mode === 'simulation') {
    return {
      label: 'Simulation',
      title: 'The workspace is filtered to simulated shipments only.',
    };
  }
  if (mode === '') {
    return {
      label: 'Simulation · all modes',
      title: 'All modes are visible, so this view can include simulated shipments.',
    };
  }
  return null;
}

// Only a connected, subscribed socket may read as 'live'. Everything else is
// the 15 s poll, and the title says which one it is (FR-RT-06, anti-slop 12).
export function pushIndicator(pushState) {
  if (pushState === 'live') {
    return {
      tone: 'good',
      val: 'live',
      title: `A Socket.IO connection to /events is open and subscribed. Polling every ${POLL_SECONDS} s still runs as a fallback.`,
    };
  }
  if (pushState === 'connecting') {
    return {
      tone: 'idle',
      val: PUSH_POLL_TEXT,
      title: `A Socket.IO connection is being established; until it subscribes the workspace polls every ${POLL_SECONDS} s.`,
    };
  }
  return {
    tone: 'idle',
    val: PUSH_POLL_TEXT,
    title: `No event stream is connected; the workspace polls the API every ${POLL_SECONDS} s.`,
  };
}

export default function Header({
  session,
  activeOrganization,
  readiness,
  pending,
  fetchedAt,
  syncError,
  exceptionCount,
  mode,
  pushState = 'poll',
  activeView = 'shipments',
  storageAreaCount = 0,
  onSelectView,
  canCreate,
  switching,
  switchError,
  onCreate,
  onSignOut,
  onSwitchOrganization,
  onRefresh,
  onShowExceptions,
}) {
  const now = useClock();
  const organizations = session?.organizations ?? [];
  const switchable = canSwitchOrganization(session);
  const role = activeOrganization?.role ?? null;

  const reachable = Boolean(readiness?.reachable);
  const database = readiness?.checks?.mongodb?.status === 'ok';
  const checking = !readiness && pending;

  const apiTone = checking ? 'idle' : reachable ? 'good' : 'bad';
  const dbTone = checking ? 'idle' : reachable ? (database ? 'good' : 'warn') : 'bad';
  const syncTone = syncError ? 'bad' : fetchedAt ? 'good' : 'idle';
  const syncText = syncError ? 'failed' : fetchedAt ? elapsedLabel(fetchedAt, now) : 'waiting';
  const flag = simulationFlag(mode);
  const push = pushIndicator(pushState);

  return (
    <header className="topbar">
      <div className="brand">
        <span className="brand__mark" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor">
            <path d="M12 2.5 20.5 7v10L12 21.5 3.5 17V7Z" strokeWidth="1.4" />
            <path d="M12 7.5v9M7.6 10v4M16.4 10v4" strokeWidth="1.4" />
          </svg>
        </span>
        <div>
          <p className="brand__eyebrow">Supply chain</p>
          <h1 className="brand__name">Control Tower</h1>
        </div>
      </div>

      <section className="session" aria-label="Session">
        <div className="session__org">
          <span className="session__label">Organization</span>
          {switchable ? (
            <select
              aria-label="Organization"
              value={session?.activeOrganizationId ?? ''}
              disabled={switching}
              onChange={(event) => onSwitchOrganization?.(event.target.value)}
            >
              {organizations.map((organization) => (
                <option key={organization.id} value={organization.id}>
                  {organization.name} · {organization.role}
                </option>
              ))}
            </select>
          ) : (
            <span className="session__orgname">
              {activeOrganization ? activeOrganization.name : 'No active organization'}
              {role ? <span className="role-chip">{role}</span> : null}
            </span>
          )}
        </div>

        <div className="session__user">
          <span className="avatar" aria-hidden="true">
            {initials(session?.user?.email)}
          </span>
          <span className="session__who">
            <span className="session__email">{session?.user?.email}</span>
            {switchable && role ? <span className="role-chip">{role}</span> : null}
          </span>
        </div>

        {switching ? <span className="session__meta">Switching…</span> : null}

        <button
          type="button"
          className="btn btn--ghost btn--sm"
          onClick={onSignOut}
          disabled={switching}
        >
          Sign out
        </button>

        {switchError ? (
          <span className="session__error" role="alert">
            {switchError}
          </span>
        ) : null}
      </section>

      <div className="topbar__spacer" />

      {flag ? (
        <span className="sim-flag" title={flag.title}>
          <span className="sim-flag__dot" aria-hidden="true" />
          {flag.label}
        </span>
      ) : null}

      <div className="conn" role="group" aria-label="Connection state">
        <span
          className={`conn__item conn__item--${apiTone}`}
          title={readiness?.detail ?? 'API health'}
        >
          <span className="conn__dot" aria-hidden="true" />
          <span className="conn__key">API</span>
          <span className="conn__val">{checking ? 'checking' : reachable ? 'up' : 'down'}</span>
        </span>
        <span
          className={`conn__item conn__item--${dbTone}`}
          title="MongoDB readiness reported by the API"
        >
          <span className="conn__dot" aria-hidden="true" />
          <span className="conn__key">DB</span>
          <span className="conn__val">{checking ? '…' : database ? 'ready' : 'unavailable'}</span>
        </span>
        <span className={`conn__item conn__item--${push.tone}`} title={push.title}>
          <span className="conn__dot" aria-hidden="true" />
          <span className="conn__key">Push</span>
          <span className="conn__val">{push.val}</span>
        </span>
        <span
          className={`conn__item conn__item--${syncTone}`}
          title="Last successful shipment fetch"
        >
          <span className="conn__dot" aria-hidden="true" />
          <span className="conn__key">Sync</span>
          <span className="conn__val">{syncText}</span>
        </span>
        <button
          type="button"
          className="conn__retry"
          aria-label="Check connection"
          title="Re-check API and database readiness"
          onClick={onRefresh}
          disabled={pending}
        >
          <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor">
            <path d="M13 8a5 5 0 1 1-1.6-3.7M13 2.5V5h-2.5" strokeWidth="1.4" />
          </svg>
        </button>
      </div>

      <button
        type="button"
        className={exceptionCount > 0 ? 'exceptions exceptions--alert' : 'exceptions'}
        onClick={onShowExceptions}
        title="Filter the shipment list to exceptions in the current result set"
      >
        <span className="exceptions__count">{exceptionCount}</span>
        <span className="exceptions__label">exceptions</span>
      </button>

      <div className="viewswitch" role="group" aria-label="Workspace view">
        <button
          type="button"
          className="viewswitch__tab"
          aria-pressed={activeView === 'shipments'}
          onClick={() => onSelectView('shipments')}
        >
          Shipments
        </button>
        <button
          type="button"
          className="viewswitch__tab"
          aria-pressed={activeView === 'storageAreas'}
          onClick={() => onSelectView('storageAreas')}
        >
          Storage areas{storageAreaCount > 0 ? ` ${storageAreaCount}` : ''}
        </button>
        <button
          type="button"
          className="viewswitch__tab"
          aria-pressed={activeView === 'inventory'}
          onClick={() => onSelectView('inventory')}
        >
          Inventory
        </button>
        <button
          type="button"
          className="viewswitch__tab"
          aria-pressed={activeView === 'orders'}
          onClick={() => onSelectView('orders')}
        >
          Orders
        </button>
        <button
          type="button"
          className="viewswitch__tab"
          aria-pressed={activeView === 'network'}
          onClick={() => onSelectView('network')}
        >
          Network
        </button>
      </div>

      {canCreate ? (
        <button type="button" className="btn btn--primary" onClick={onCreate}>
          <span className="btn__plus" aria-hidden="true">
            +
          </span>
          New shipment
        </button>
      ) : null}
    </header>
  );
}
