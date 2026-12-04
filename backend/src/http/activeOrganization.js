import { HttpError } from '../auth/httpError.js';

export function activeOrganizationId(req) {
  const organizationId = req.auth?.session?.activeOrganizationId;
  if (!organizationId) {
    throw new HttpError(
      409,
      'ORGANIZATION_NOT_SELECTED',
      'Select an organization before using shipments.',
    );
  }
  return organizationId;
}
