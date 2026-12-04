import { allowedNextStatuses } from '../../domain/shipmentLifecycle.js';

function isoOrNull(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function toPlace(place) {
  if (!place || !place.point) return null;
  return { label: place.label ?? null, point: place.point };
}

export function toShipmentResource(shipment) {
  return {
    id: String(shipment._id),
    organizationId: String(shipment.organizationId),
    reference: shipment.reference,
    mode: shipment.mode,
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
    expectedDeliveryAt: isoOrNull(shipment.expectedDeliveryAt),
    deliveredAt: isoOrNull(shipment.deliveredAt),
    createdAt: isoOrNull(shipment.createdAt),
    updatedAt: isoOrNull(shipment.updatedAt),
  };
}
