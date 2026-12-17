export const PERMISSIONS = Object.freeze({
  SHIPMENT_READ: 'shipment.read',
  SHIPMENT_CREATE: 'shipment.create',
  SHIPMENT_UPDATE: 'shipment.update',
  SHIPMENT_ASSIGN_CARRIER: 'shipment.assignCarrier',
  SHIPMENT_REROUTE: 'shipment.reroute',
  EXCEPTION_ACKNOWLEDGE: 'exception.acknowledge',
  EXCEPTION_RESOLVE: 'exception.resolve',
  CARRIER_WRITE: 'carrier.write',
  HUB_WRITE: 'hub.write',
  INVENTORY_WRITE: 'inventory.write',
  ORDER_WRITE: 'order.write',
  // ADR 0023: the customer portal is a separate identity with its own scope.
  CUSTOMER_READ: 'customer.read',
  CUSTOMER_WRITE: 'customer.write',
  ORDER_PLACE: 'order.place',
  PORTAL_READ: 'portal.read',
  STORAGE_AREA_READ: 'storage_area.read',
  STORAGE_AREA_WRITE: 'storage_area.write',
  MEMBER_MANAGE: 'member.manage',
  ORGANIZATION_MANAGE: 'organization.manage',
  ANALYTICS_READ: 'analytics.read',
  AUDIT_READ: 'audit.read',
});

export const ROLES = Object.freeze({
  ORG_ADMIN: 'org_admin',
  OPS_MANAGER: 'ops_manager',
  DISPATCHER: 'dispatcher',
  VIEWER: 'viewer',
  // A customer portal user: only their own orders, never the control tower.
  CUSTOMER: 'customer',
});

const READ_ONLY = [PERMISSIONS.SHIPMENT_READ, PERMISSIONS.ANALYTICS_READ, PERMISSIONS.STORAGE_AREA_READ];

// Phase 3: a dispatcher places orders and receives stock (PROJECT.md §3), so it
// holds order.write and inventory.write. A viewer holds neither.
const MATRIX = Object.freeze({
  [ROLES.ORG_ADMIN]: new Set(Object.values(PERMISSIONS)),
  [ROLES.OPS_MANAGER]: new Set([
    ...READ_ONLY,
    PERMISSIONS.SHIPMENT_CREATE,
    PERMISSIONS.SHIPMENT_UPDATE,
    PERMISSIONS.SHIPMENT_ASSIGN_CARRIER,
    PERMISSIONS.SHIPMENT_REROUTE,
    PERMISSIONS.EXCEPTION_ACKNOWLEDGE,
    PERMISSIONS.EXCEPTION_RESOLVE,
    PERMISSIONS.CARRIER_WRITE,
    PERMISSIONS.HUB_WRITE,
    PERMISSIONS.INVENTORY_WRITE,
    PERMISSIONS.ORDER_WRITE,
    PERMISSIONS.STORAGE_AREA_WRITE,
    PERMISSIONS.AUDIT_READ,
    PERMISSIONS.CUSTOMER_READ,
    PERMISSIONS.CUSTOMER_WRITE,
  ]),
  [ROLES.DISPATCHER]: new Set([
    ...READ_ONLY,
    PERMISSIONS.SHIPMENT_CREATE,
    PERMISSIONS.SHIPMENT_UPDATE,
    PERMISSIONS.SHIPMENT_ASSIGN_CARRIER,
    PERMISSIONS.SHIPMENT_REROUTE,
    PERMISSIONS.EXCEPTION_ACKNOWLEDGE,
    PERMISSIONS.INVENTORY_WRITE,
    PERMISSIONS.ORDER_WRITE,
    PERMISSIONS.STORAGE_AREA_WRITE,
    PERMISSIONS.CUSTOMER_READ,
  ]),
  [ROLES.VIEWER]: new Set(READ_ONLY),
  // No shipment, hub, stock or analytics read: the portal endpoints are the only
  // surface this identity can reach, and they filter by its own account.
  [ROLES.CUSTOMER]: new Set([PERMISSIONS.ORDER_PLACE, PERMISSIONS.PORTAL_READ]),
});

const NO_PERMISSIONS = new Set();

export function permissionsForRole(role) {
  return MATRIX[role] ?? NO_PERMISSIONS;
}

export function hasPermission(role, permission) {
  return permissionsForRole(role).has(permission);
}
