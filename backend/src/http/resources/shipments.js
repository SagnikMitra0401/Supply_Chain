import { allowedNextStatuses } from '../../domain/shipmentLifecycle.js';
import { shipmentKind } from '../../domain/shipments.js';

function isoOrNull(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function toPlace(place) {
  if (!place || !place.point) return null;
  return { label: place.label ?? null, point: place.point };
}

function toIdOrNull(value) {
  return value ? String(value) : null;
}

function toException(exception) {
  if (!exception) return null;
  return {
    state: exception.state,
    openedAt: isoOrNull(exception.openedAt),
    openedBy: toIdOrNull(exception.openedBy),
    acknowledgedAt: isoOrNull(exception.acknowledgedAt),
    acknowledgedBy: toIdOrNull(exception.acknowledgedBy),
    resolvedAt: isoOrNull(exception.resolvedAt),
    resolvedBy: toIdOrNull(exception.resolvedBy),
    resolutionNote: exception.resolutionNote ?? null,
  };
}

export function toShipmentResource(shipment) {
  return {
    id: String(shipment._id),
    organizationId: String(shipment.organizationId),
    reference: shipment.reference,
    mode: shipment.mode,
    kind: shipmentKind(shipment),
    orderId: shipment.orderId ? String(shipment.orderId) : null,
    fromHubId: shipment.fromHubId ? String(shipment.fromHubId) : null,
    toHubId: shipment.toHubId ? String(shipment.toHubId) : null,
    status: shipment.status,
    carrierId: shipment.carrierId ? String(shipment.carrierId) : null,
    origin: toPlace(shipment.origin),
    destination: toPlace(shipment.destination),
    currentLocation: shipment.currentLocation
      ? {
          point: shipment.currentLocation,
          type: shipment.locationType ?? 'unknown',
          observedAt: isoOrNull(shipment.locationObservedAt),
        }
      : null,
    allowedNextStatuses: allowedNextStatuses(shipment.status),
    // Route geometry is optional; the map draws it only when it is a real
    // LineString. A null value must stay null rather than be replaced by a
    // straight origin-destination line the carrier never planned.
    plannedRoute:
      shipment.plannedRoute?.type === 'LineString' &&
      Array.isArray(shipment.plannedRoute.coordinates)
        ? { type: 'LineString', coordinates: shipment.plannedRoute.coordinates }
        : null,
    expectedDeliveryAt: isoOrNull(shipment.expectedDeliveryAt),
    deliveredAt: isoOrNull(shipment.deliveredAt),
    exception: toException(shipment.exception),
    createdAt: isoOrNull(shipment.createdAt),
    updatedAt: isoOrNull(shipment.updatedAt),
  };
}
