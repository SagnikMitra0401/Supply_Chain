const LOG_LEVELS = ['debug', 'info', 'warn', 'error'];
const NODE_ENVS = ['development', 'test', 'production'];
const DEFAULT_PORT = 4000;
const DEFAULT_LOG_LEVEL = 'info';
const DEFAULT_NODE_ENV = 'development';
// Generous enough for a normal operator session (and the Playwright suite),
// while still bounding an abusive client. 600 requests per minute per session.
const DEFAULT_RATE_WINDOW_SECONDS = 60;
const DEFAULT_RATE_MAX = 600;
// Phase 2 outbox relay. The relay is in-process (ADR 0017); these bound its
// poll interval, the claim lease and the retry budget.
const DEFAULT_OUTBOX_INTERVAL_MS = 1000;
const DEFAULT_OUTBOX_LEASE_MS = 30000;
const DEFAULT_OUTBOX_MAX_ATTEMPTS = 8;

export function loadEnv(source = process.env) {
  const errors = [];

  const nodeEnv = (source.NODE_ENV ?? DEFAULT_NODE_ENV).trim().toLowerCase();
  if (!NODE_ENVS.includes(nodeEnv)) {
    errors.push(`NODE_ENV must be one of ${NODE_ENVS.join(', ')}.`);
  }

  const port = readPort(source.PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    errors.push('PORT must be an integer between 1 and 65535.');
  }

  const mongodbUri = readRequired(source, 'MONGODB_URI', errors);
  if (mongodbUri !== null && !isMongoUri(mongodbUri)) {
    errors.push('MONGODB_URI must start with mongodb:// or mongodb+srv://.');
  } else if (mongodbUri !== null && hasPlaceholder(mongodbUri)) {
    errors.push(
      'MONGODB_URI still contains a placeholder; set the real value in backend/.env and keep it out of source control.',
    );
  }

  const clientOrigin = readRequired(source, 'CLIENT_ORIGIN', errors);
  if (clientOrigin !== null && !isBareOrigin(clientOrigin)) {
    errors.push('CLIENT_ORIGIN must be a bare origin such as http://localhost:5173.');
  }

  const logLevel = (source.LOG_LEVEL ?? DEFAULT_LOG_LEVEL).trim().toLowerCase();
  if (!LOG_LEVELS.includes(logLevel)) {
    errors.push(`LOG_LEVEL must be one of ${LOG_LEVELS.join(', ')}.`);
  }

  const simulationAllowed = readBoolean(
    source.ALLOW_SIMULATION,
    nodeEnv === 'production' ? false : true,
  );
  if (simulationAllowed === null) {
    errors.push('ALLOW_SIMULATION must be true or false.');
  }

  const rateLimitWindowSeconds = readInteger(
    source.RATE_LIMIT_WINDOW_SECONDS,
    DEFAULT_RATE_WINDOW_SECONDS,
    {
      min: 1,
      max: 3600,
      name: 'RATE_LIMIT_WINDOW_SECONDS',
      errors,
    },
  );
  const rateLimitMax = readInteger(source.RATE_LIMIT_MAX, DEFAULT_RATE_MAX, {
    min: 1,
    max: 100000,
    name: 'RATE_LIMIT_MAX',
    errors,
  });

  const outboxEnabled = readBoolean(source.OUTBOX_ENABLED, true);
  if (outboxEnabled === null) {
    errors.push('OUTBOX_ENABLED must be true or false.');
  }

  const outboxIntervalMs = readInteger(source.OUTBOX_INTERVAL_MS, DEFAULT_OUTBOX_INTERVAL_MS, {
    min: 100,
    max: 60000,
    name: 'OUTBOX_INTERVAL_MS',
    errors,
  });
  const outboxLeaseMs = readInteger(source.OUTBOX_LEASE_MS, DEFAULT_OUTBOX_LEASE_MS, {
    min: 5000,
    max: 600000,
    name: 'OUTBOX_LEASE_MS',
    errors,
  });
  const outboxMaxAttempts = readInteger(source.OUTBOX_MAX_ATTEMPTS, DEFAULT_OUTBOX_MAX_ATTEMPTS, {
    min: 1,
    max: 50,
    name: 'OUTBOX_MAX_ATTEMPTS',
    errors,
  });

  // Redis is optional and never on the correctness path (ADR 0018). Both the
  // TCP URL (unused by Phase 2 code) and the REST pair are accepted so a
  // deployment can document what it has; neither is required.
  const redisUrl = readOptionalUrl(source.REDIS_URL, 'REDIS_URL', errors);
  const redisRestUrl = readOptionalUrl(
    source.UPSTASH_REDIS_REST_URL,
    'UPSTASH_REDIS_REST_URL',
    errors,
  );
  const redisRestToken = readOptionalString(source.UPSTASH_REDIS_REST_TOKEN);

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    config: {
      nodeEnv,
      port,
      mongodbUri,
      clientOrigin,
      logLevel,
      allowSimulation: simulationAllowed === true,
      rateLimit: {
        windowMs: rateLimitWindowSeconds * 1000,
        max: rateLimitMax,
      },
      outbox: {
        enabled: outboxEnabled === true,
        intervalMs: outboxIntervalMs,
        leaseMs: outboxLeaseMs,
        maxAttempts: outboxMaxAttempts,
      },
      redis: {
        url: redisUrl,
        restUrl: redisRestUrl,
        restToken: redisRestToken,
        configured: Boolean(redisRestUrl && redisRestToken),
      },
    },
  };
}

export function describeEnvErrors(errors) {
  return `Invalid configuration:\n${errors.map((message) => `- ${message}`).join('\n')}`;
}

function readPort(value) {
  if (value === undefined || String(value).trim() === '') return DEFAULT_PORT;
  return Number(String(value).trim());
}

function readRequired(source, name, errors) {
  const value = source[name];
  if (typeof value !== 'string' || value.trim() === '') {
    errors.push(`${name} is required.`);
    return null;
  }
  return value.trim();
}

function isMongoUri(value) {
  return value.startsWith('mongodb://') || value.startsWith('mongodb+srv://');
}

function hasPlaceholder(value) {
  return /<[^<>\s]+>/.test(value);
}

function isBareOrigin(value) {
  try {
    return new URL(value).origin === value;
  } catch {
    return false;
  }
}

function readBoolean(value, fallback) {
  if (value === undefined || String(value).trim() === '') return fallback;

  const normalized = String(value).trim().toLowerCase();
  if (normalized === 'true') return true;
  if (normalized === 'false') return false;
  return null;
}

function readOptionalUrl(value, name, errors) {
  if (value === undefined || String(value).trim() === '') return null;

  const trimmed = String(value).trim();
  if (hasPlaceholder(trimmed)) {
    errors.push(`${name} still contains a placeholder.`);
    return null;
  }

  try {
    const url = new URL(trimmed);
    if (url.protocol !== 'redis:' && url.protocol !== 'rediss:' && url.protocol !== 'https:') {
      errors.push(`${name} must use redis:, rediss: or https:.`);
      return null;
    }
    return trimmed;
  } catch {
    errors.push(`${name} must be a valid URL.`);
    return null;
  }
}

function readOptionalString(value) {
  if (value === undefined || String(value).trim() === '') return null;
  return String(value).trim();
}

function readInteger(value, fallback, { min, max, name, errors }) {
  if (value === undefined || String(value).trim() === '') return fallback;

  const parsed = Number(String(value).trim());
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    errors.push(`${name} must be an integer between ${min} and ${max}.`);
    return fallback;
  }
  return parsed;
}
