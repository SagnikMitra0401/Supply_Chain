export async function insertEventOnce(session, document) {
  const collection = session.client.db().collection('trackingEvents');
  const key = { organizationId: document.organizationId, eventId: document.eventId };

  const existing = await collection.findOne(key, { session });
  if (existing) return { event: existing, inserted: false };

  try {
    await collection.insertOne(document, { session });
  } catch (error) {
    if (error?.code === 11000 && error?.keyPattern?.eventId) {
      const original = await collection.findOne(key);
      if (original) return { event: original, inserted: false };
    }
    throw error;
  }

  return { event: document, inserted: true };
}
