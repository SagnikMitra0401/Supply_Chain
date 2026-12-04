export function toCarrierResource(carrier) {
  return {
    id: String(carrier._id),
    name: carrier.name,
    integrationType: carrier.integrationType,
    integrationStatus: carrier.integrationStatus,
  };
}
