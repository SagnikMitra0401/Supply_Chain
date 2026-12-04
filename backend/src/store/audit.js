// Generic audit writer. Audit entries are organization-scoped and describe any
// resource type, not just shipments: `resourceType` names the collection-like
// kind ("shipment", "organization", "membership") and `resourceId` is that
// resource's id. Callers never invent a shipment id to satisfy the field.
export function createAuditStore(db) {
  const auditLogs = db.collection('auditLogs');

  return {
    async append(
      {
        organizationId,
        actorId = null,
        action,
        resourceType,
        resourceId,
        reason = null,
        correlationId = null,
        occurredAt = new Date(),
        metadata = {},
      },
      { session } = {},
    ) {
      const document = {
        organizationId,
        actorType: actorId ? 'user' : 'system',
        actorId: actorId ?? null,
        action,
        resourceType,
        resourceId,
        reason,
        correlationId: correlationId ?? null,
        occurredAt,
        metadata,
      };

      await auditLogs.insertOne(document, session ? { session } : {});
      return document;
    },
  };
}
