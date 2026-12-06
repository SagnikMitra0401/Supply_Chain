import { ValidationError } from '../domain/validation.js';
import { toObjectId } from '../lib/ids.js';

export const OUTBOX_TOPICS = Object.freeze(['trackingEvent']);

export async function enqueueOutbox(session, event, options = {}) {
  if (!session?.client) {
    throw new ValidationError('An active session is required to enqueue an outbox record.');
  }

  const organizationId = toObjectId(event?.organizationId);
  if (!organizationId) {
    throw new ValidationError('organizationId is invalid.');
  }
  if (typeof event?.eventId !== 'string' || event.eventId.length === 0) {
    throw new ValidationError('eventId is required.');
  }

  const topic = options.topic ?? 'trackingEvent';
  if (!OUTBOX_TOPICS.includes(topic)) {
    throw new ValidationError(`topic must be one of ${OUTBOX_TOPICS.join(', ')}.`);
  }

  const now = new Date();
  const collection = session.client.db().collection('outbox');

  try {
    await collection.insertOne(
      buildOutboxRecord({ organizationId, eventId: event.eventId, topic, now }),
      {
        session,
      },
    );
  } catch (error) {
    if (error?.code === 11000) return { enqueued: false };
    throw error;
  }

  return { enqueued: true };
}

function buildOutboxRecord({ organizationId, eventId, topic, now }) {
  return {
    organizationId,
    eventId,
    topic,
    status: 'pending',
    attempts: 0,
    nextAttemptAt: now,
    claimedBy: null,
    claimedAt: null,
    publishedAt: null,
    lastErrorCode: null,
    createdAt: now,
    updatedAt: now,
  };
}
