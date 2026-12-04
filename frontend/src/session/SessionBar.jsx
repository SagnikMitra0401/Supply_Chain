import { canSwitchOrganization } from './organizationSwitch.js';

export default function SessionBar({
  session,
  error = null,
  switching = false,
  onSignOut,
  onSwitchOrganization,
}) {
  if (!session) return null;

  const organizations = session.organizations ?? [];
  const active = organizations.find((org) => org.id === session.activeOrganizationId) ?? null;
  const switchable = canSwitchOrganization(session);

  return (
    <section className="session" aria-label="Session">
      <span className="session__who">{session.user.email}</span>

      {switchable ? (
        <label className="field session__org">
          <span>Organization</span>
          <select
            aria-label="Organization"
            value={session.activeOrganizationId ?? ''}
            disabled={switching}
            onChange={(event) => onSwitchOrganization?.(event.target.value)}
          >
            {organizations.map((organization) => (
              <option key={organization.id} value={organization.id}>
                {organization.name} · {organization.role}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <span className="session__meta">
          {active ? `${active.name} · ${active.role}` : 'No active organization'}
        </span>
      )}

      {switching ? <span className="session__meta">Switching…</span> : null}

      <button type="button" className="retry" onClick={onSignOut} disabled={switching}>
        Sign out
      </button>

      {error ? (
        <p className="feedback feedback--error feedback--inline" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
}
