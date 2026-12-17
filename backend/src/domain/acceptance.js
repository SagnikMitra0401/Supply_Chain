import { ValidationError } from './validation.js';

// C7: acceptance is a one-way decision with a required reason on decline. The
// rule is pure so it is tested without a database.
export function validateAcceptanceDecision({ decision, reason = null } = {}) {
  if (decision !== 'accept' && decision !== 'decline') {
    throw new ValidationError('decision must be accept or decline.');
  }

  const note = typeof reason === 'string' ? reason.trim() : '';
  if (decision === 'decline' && note.length === 0) {
    throw new ValidationError('A decline needs a reason.');
  }
  if (note.length > 500) {
    throw new ValidationError('reason must be at most 500 characters.');
  }

  return { state: decision === 'accept' ? 'accepted' : 'declined', note: note || null };
}
