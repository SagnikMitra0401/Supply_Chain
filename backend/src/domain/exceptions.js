import { ValidationError, parseOptionalText, parseText } from './validation.js';

export const EXCEPTION_STATES = Object.freeze(['open', 'acknowledged', 'resolved']);

export function parseAcknowledgeInput(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ValidationError('Exception acknowledge payload must be an object.');
  }

  return {
    note: parseOptionalText(input.note, 'note', { maxLength: 500 }),
  };
}

export function parseResolveInput(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ValidationError('Exception resolve payload must be an object.');
  }

  if (input.note === undefined || input.note === null || input.note === '') {
    throw new ValidationError('note is required.');
  }

  return {
    note: parseText(input.note, 'note', { maxLength: 500 }),
  };
}

export function openExceptionRecord({ actorId = null, at }) {
  return {
    state: 'open',
    openedAt: at,
    openedBy: actorId ?? null,
    acknowledgedAt: null,
    acknowledgedBy: null,
    resolvedAt: null,
    resolvedBy: null,
    resolutionNote: null,
  };
}
