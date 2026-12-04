export default function SessionBar({ session, error = null, onSignOut }) {
  if (!session) return null;

  const active =
    session.organizations.find(
      (organization) => organization.id === session.activeOrganizationId,
    ) ?? null;

  return (
    <section className="session" aria-label="Session">
      <span className="session__who">{session.user.email}</span>
      <span className="session__meta">
        {active ? `${active.name} · ${active.role}` : 'No active organization'}
      </span>
      <button type="button" className="retry" onClick={onSignOut}>
        Sign out
      </button>
      {error ? (
        <p className="session__error form-error" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
}
