import { ensureIndexes } from './indexes.js';

// ADR 0010: the API must not accept writes before the reviewed indexes exist.
// A failure here is fatal so the process cannot serve traffic without the
// unique reference index or the geospatial indexes.
export class IndexSetupError extends Error {
  constructor(cause) {
    super('Index setup failed; refusing to start.', { cause });
    this.name = 'IndexSetupError';
    this.code = cause?.code ?? 'unknown';
  }
}

export async function requireIndexes(db) {
  try {
    await ensureIndexes(db);
  } catch (error) {
    throw new IndexSetupError(error);
  }
}
