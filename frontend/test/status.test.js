import { describe, expect, it } from 'vitest';
import { toStatusView } from '../src/health/status.js';

const checkedAt = '2026-12-03T10:00:00.000Z';

describe('toStatusView', () => {
  it('shows a checking state before the first result', () => {
    const view = toStatusView(null);

    expect(view.state).toBe('checking');
    expect(view.label).toMatch(/checking/i);
  });

  it('treats a reachable, ready API as ready', () => {
    const view = toStatusView({
      reachable: true,
      ready: true,
      status: 'ok',
      checks: { mongodb: { status: 'ok', latencyMs: 2 } },
      checkedAt,
    });

    expect(view.state).toBe('ready');
    expect(view.tone).toBe('positive');
  });

  it('separates a reachable but unready API from a network failure', () => {
    const degraded = toStatusView({
      reachable: true,
      ready: false,
      status: 'degraded',
      checks: { mongodb: { status: 'unavailable' } },
      checkedAt,
    });
    const unreachable = toStatusView({
      reachable: false,
      ready: false,
      status: 'unreachable',
      checks: null,
      checkedAt,
    });

    expect(degraded.state).toBe('degraded');
    expect(unreachable.state).toBe('unreachable');
    expect(degraded.detail).not.toBe(unreachable.detail);
  });

  it('names the timeout case', () => {
    const view = toStatusView({
      reachable: false,
      ready: false,
      status: 'timeout',
      checks: null,
      checkedAt,
    });

    expect(view.detail).toMatch(/timed out/i);
  });

  it('does not claim readiness when the API responded with an unexpected status', () => {
    const view = toStatusView({
      reachable: true,
      ready: false,
      status: 'http_500',
      checks: null,
      checkedAt,
    });

    expect(view.state).toBe('degraded');
  });
});
