import { describe, expect, it } from 'vitest';
import {
  canSwitchOrganization,
  otherOrganizations,
  switchErrorMessage,
} from '../../src/session/organizationSwitch.js';

const session = {
  activeOrganizationId: 'org-1',
  organizations: [
    { id: 'org-1', name: 'Acme Logistics', role: 'dispatcher' },
    { id: 'org-2', name: 'Beta Freight', role: 'viewer' },
  ],
};

describe('organization switching', () => {
  it('lists only the organizations the user is not already in', () => {
    expect(otherOrganizations(session).map((org) => org.id)).toEqual(['org-2']);
    expect(canSwitchOrganization(session)).toBe(true);
  });

  it('hides the switcher when there is no choice', () => {
    const single = { ...session, organizations: [session.organizations[0]] };
    expect(canSwitchOrganization(single)).toBe(false);
    expect(canSwitchOrganization(null)).toBe(false);
    expect(otherOrganizations(null)).toEqual([]);
  });

  it('keeps a 403 as a refused switch, not a sign-out', () => {
    expect(
      switchErrorMessage(
        { status: 403, body: { error: { message: 'Not a member.' } } },
        'fallback',
      ),
    ).toBe('Not a member.');
    expect(switchErrorMessage({ status: 403, body: null }, 'fallback')).toMatch(
      /do not have access/i,
    );
    expect(switchErrorMessage({ status: 429 }, 'fallback')).toBe('fallback');
    expect(switchErrorMessage(null, 'fallback')).toBe('fallback');
  });
});
