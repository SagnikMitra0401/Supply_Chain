import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PERMISSIONS,
  ROLES,
  hasPermission,
  permissionsForRole,
} from '../../src/auth/permissions.js';

test('organization administrators hold every permission', () => {
  const granted = permissionsForRole(ROLES.ORG_ADMIN);
  assert.equal(granted.size, Object.values(PERMISSIONS).length);
});

test('viewers may read shipments, analytics and storage areas only', () => {
  const granted = permissionsForRole(ROLES.VIEWER);

  // ADR 0019: storage areas are readable context, so a viewer may list them, but never
  // create or change one.
  assert.deepEqual(
    [...granted].sort(),
    [PERMISSIONS.ANALYTICS_READ, PERMISSIONS.SHIPMENT_READ, PERMISSIONS.STORAGE_AREA_READ].sort(),
  );
  assert.equal(hasPermission(ROLES.VIEWER, PERMISSIONS.SHIPMENT_CREATE), false);
  assert.equal(hasPermission(ROLES.VIEWER, PERMISSIONS.MEMBER_MANAGE), false);
  assert.equal(hasPermission(ROLES.VIEWER, PERMISSIONS.STORAGE_AREA_WRITE), false);
});

test('dispatchers manage shipments but not carrier or member records', () => {
  assert.equal(hasPermission(ROLES.DISPATCHER, PERMISSIONS.SHIPMENT_CREATE), true);
  assert.equal(hasPermission(ROLES.DISPATCHER, PERMISSIONS.SHIPMENT_ASSIGN_CARRIER), true);
  assert.equal(hasPermission(ROLES.DISPATCHER, PERMISSIONS.SHIPMENT_REROUTE), true);
  assert.equal(hasPermission(ROLES.DISPATCHER, PERMISSIONS.EXCEPTION_ACKNOWLEDGE), true);
  assert.equal(hasPermission(ROLES.DISPATCHER, PERMISSIONS.EXCEPTION_RESOLVE), false);
  assert.equal(hasPermission(ROLES.DISPATCHER, PERMISSIONS.CARRIER_WRITE), false);
  assert.equal(hasPermission(ROLES.DISPATCHER, PERMISSIONS.MEMBER_MANAGE), false);
  assert.equal(hasPermission(ROLES.DISPATCHER, PERMISSIONS.AUDIT_READ), false);
});

test('operations managers resolve exceptions, manage records and read the audit trail', () => {
  assert.equal(hasPermission(ROLES.OPS_MANAGER, PERMISSIONS.EXCEPTION_RESOLVE), true);
  assert.equal(hasPermission(ROLES.OPS_MANAGER, PERMISSIONS.CARRIER_WRITE), true);
  assert.equal(hasPermission(ROLES.OPS_MANAGER, PERMISSIONS.HUB_WRITE), true);
  assert.equal(hasPermission(ROLES.OPS_MANAGER, PERMISSIONS.AUDIT_READ), true);
  assert.equal(hasPermission(ROLES.OPS_MANAGER, PERMISSIONS.MEMBER_MANAGE), false);
});

test('a customer portal user holds only the portal permissions', () => {
  assert.deepEqual(
    [...permissionsForRole(ROLES.CUSTOMER)].sort(),
    [PERMISSIONS.ORDER_PLACE, PERMISSIONS.PORTAL_READ].sort(),
  );
  // ADR 0023: a customer never reads the tower, a hub or the stock ledger.
  assert.equal(hasPermission(ROLES.CUSTOMER, PERMISSIONS.SHIPMENT_READ), false);
  assert.equal(hasPermission(ROLES.CUSTOMER, PERMISSIONS.ORDER_WRITE), false);
  assert.equal(hasPermission(ROLES.CUSTOMER, PERMISSIONS.ANALYTICS_READ), false);
  assert.equal(hasPermission(ROLES.CUSTOMER, PERMISSIONS.CUSTOMER_WRITE), false);
});

test('unknown roles receive no permissions', () => {
  assert.equal(hasPermission('platform_admin', PERMISSIONS.SHIPMENT_READ), false);
  assert.equal(permissionsForRole(undefined).size, 0);
});
