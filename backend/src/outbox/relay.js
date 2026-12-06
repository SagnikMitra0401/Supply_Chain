const DEFAULTS = Object.freeze({
  pollIntervalMs: 1000,
  leaseMs: 30_000,
  maxAttempts: 8,
  batchSize: 20,
  baseDelayMs: 500,
  maxDelayMs: 60_000,
});

export function createOutboxRelay({ db, publish, logger, config = {} }) {
  if (!db) throw new Error('createOutboxRelay requires a database handle.');
  if (typeof publish !== 'function') {
    throw new Error('createOutboxRelay requires a publish(event) function.');
  }

  const settings = { ...DEFAULTS, ...config };
  const relayId = `relay-${process.pid}-${Math.random().toString(36).slice(2, 10)}`;
  const outbox = db.collection('outbox');
  const trackingEvents = db.collection('trackingEvents');
  let timer = null;
  let running = false;

  async function runOnce(now = new Date()) {
    await reclaimExpiredClaims(now);

    let processed = 0;
    for (let index = 0; index < settings.batchSize; index += 1) {
      const record = await claimNext(now);
      if (!record) break;
      await deliver(record, now);
      processed += 1;
    }
    return { processed };
  }

  async function reclaimExpiredClaims(now) {
    const cutoff = new Date(now.getTime() - settings.leaseMs);
    await outbox.updateMany(
      { status: 'claimed', claimedAt: { $lt: cutoff } },
      { $set: { status: 'pending', claimedBy: null, claimedAt: null, updatedAt: now } },
    );
  }

  function claimNext(now) {
    return outbox.findOneAndUpdate(
      { status: 'pending', nextAttemptAt: { $lte: now } },
      { $set: { status: 'claimed', claimedBy: relayId, claimedAt: now, updatedAt: now } },
      { sort: { nextAttemptAt: 1, createdAt: 1 }, returnDocument: 'after' },
    );
  }

  async function deliver(record, now) {
    let event;
    try {
      event = await loadEvent(record);
    } catch (error) {
      await recordFailure(record, now, error?.code ?? 'EVENT_LOOKUP_FAILED');
      return;
    }

    try {
      await publish(event);
    } catch (error) {
      await recordFailure(record, now, error?.code ?? 'PUBLISH_FAILED');
      return;
    }

    await outbox.updateOne(
      { _id: record._id, status: 'claimed' },
      {
        $set: {
          status: 'published',
          publishedAt: now,
          lastErrorCode: null,
          claimedBy: null,
          claimedAt: null,
          updatedAt: now,
        },
      },
    );
  }

  async function loadEvent(record) {
    const event = await trackingEvents.findOne({
      organizationId: record.organizationId,
      eventId: record.eventId,
    });
    if (!event) {
      const error = new Error('Tracking event was not found for outbox record.');
      error.code = 'EVENT_NOT_FOUND';
      throw error;
    }
    return event;
  }

  async function recordFailure(record, now, errorCode) {
    const attempts = (record.attempts ?? 0) + 1;
    const deadLetter = attempts >= settings.maxAttempts;
    const nextAttemptAt = new Date(now.getTime() + backoffMs(attempts, Math.random, settings));

    await outbox.updateOne(
      { _id: record._id, status: 'claimed' },
      {
        $set: {
          status: deadLetter ? 'deadLetter' : 'pending',
          attempts,
          nextAttemptAt,
          lastErrorCode: deadLetter ? 'MAX_ATTEMPTS_EXCEEDED' : safeCode(errorCode),
          claimedBy: null,
          claimedAt: null,
          updatedAt: now,
        },
      },
    );

    logger?.warn?.('outbox delivery failed', {
      eventId: record.eventId,
      attempts,
      deadLetter,
    });
  }

  function start() {
    if (running) return;
    running = true;

    const tick = async () => {
      if (!running) return;
      try {
        await runOnce();
      } catch (error) {
        logger?.error?.('outbox relay tick failed', { code: safeCode(error?.code) });
      }
      if (running) timer = setTimeout(tick, settings.pollIntervalMs);
    };

    timer = setTimeout(tick, 0);
  }

  function stop() {
    running = false;
    if (timer) clearTimeout(timer);
    timer = null;
  }

  return { runOnce, start, stop, relayId };
}

export function backoffMs(attempts, random = Math.random, options = {}) {
  const base = options.baseDelayMs ?? DEFAULTS.baseDelayMs;
  const max = options.maxDelayMs ?? DEFAULTS.maxDelayMs;
  // A relay configured with tighter attempts must also be able to use tighter
  // delays; the defaults stay 500 ms base and a 60 s cap with jitter.
  const exponential = 2 ** attempts * base;
  const capped = Math.min(exponential, max);
  return Math.floor(capped * (0.5 + random() * 0.5));
}

function safeCode(value) {
  return typeof value === 'string' && value.length > 0 ? value : 'UNKNOWN_ERROR';
}
