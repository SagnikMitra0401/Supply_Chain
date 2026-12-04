// A switch changes the tenant, so nothing from the previous organization may
// survive it: App clears filters, search, selection, map extent and analytics
// (ADR 0009, DESIGN_GAPS 15). These helpers keep the switch decision pure.

export function otherOrganizations(session) {
  return (session?.organizations ?? []).filter(
    (organization) => organization.id !== session?.activeOrganizationId,
  );
}

export function canSwitchOrganization(session) {
  return otherOrganizations(session).length > 0;
}

// 403 means "not a member of that organization", which is a rejected switch,
// not an expired session. The user stays signed in.
export function switchErrorMessage(result, fallback) {
  if (!result) return fallback;
  if (result.status === 403) {
    return result.body?.error?.message ?? 'You do not have access to that organization.';
  }
  return fallback;
}
