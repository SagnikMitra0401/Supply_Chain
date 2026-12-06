import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import Header, { pushIndicator } from '../../src/shell/Header.jsx';

function renderHeader(pushState) {
  return render(
    <Header
      session={{ user: { email: 'dispatcher@example.test' } }}
      activeOrganization={{ name: 'Acme Logistics', role: 'dispatcher' }}
      readiness={{ reachable: true, checks: { mongodb: { status: 'ok' } } }}
      pending={false}
      fetchedAt={Date.now()}
      syncError={null}
      exceptionCount={0}
      mode="live"
      pushState={pushState}
      canCreate={false}
      switching={false}
      switchError={null}
      onCreate={() => {}}
      onSignOut={() => {}}
      onSwitchOrganization={() => {}}
      onRefresh={() => {}}
      onShowExceptions={() => {}}
    />,
  );
}

function pushItem(container) {
  const item = [...container.querySelectorAll('.conn__item')].find((element) =>
    element.textContent.includes('Push'),
  );
  return item;
}

describe('honest push telemetry', () => {
  it('shows live only when the socket is connected and subscribed', () => {
    const { container } = renderHeader('live');
    const item = pushItem(container);

    expect(item.textContent).toContain('live');
    expect(item.textContent).not.toContain('poll');
    expect(item.getAttribute('title')).toMatch(/open and subscribed/);
  });

  it('shows poll 15s when realtime is off', () => {
    const { container } = renderHeader('poll');
    const item = pushItem(container);

    expect(item.textContent).toContain('poll 15s');
    expect(item.textContent).not.toContain('live');
    expect(item.getAttribute('title')).toMatch(/polls the API every 15 s/);
  });

  it('shows poll 15s while a connection is still being established', () => {
    const { container } = renderHeader('connecting');
    const item = pushItem(container);

    expect(item.textContent).toContain('poll 15s');
    expect(item.getAttribute('title')).toMatch(/being established/);
  });

  it('shows poll 15s when a previously live socket drops', () => {
    const { container } = renderHeader('offline');
    const item = pushItem(container);

    expect(item.textContent).toContain('poll 15s');
  });

  it('has no pulsing or glowing indicator', () => {
    const { container } = renderHeader('live');

    expect(container.querySelectorAll('[class*="pulse"], [class*="glow"]')).toHaveLength(0);
  });

  it('keeps the four-part telemetry layout next to the retry control', () => {
    const { container } = renderHeader('poll');
    const keys = [...container.querySelectorAll('.conn__key')].map((node) => node.textContent);

    expect(keys).toEqual(['API', 'DB', 'Push', 'Sync']);
  });

  it('derives the label and tone from the state', () => {
    expect(pushIndicator('live')).toMatchObject({ val: 'live', tone: 'good' });
    expect(pushIndicator('poll')).toMatchObject({ val: 'poll 15s', tone: 'idle' });
    expect(pushIndicator('connecting')).toMatchObject({ val: 'poll 15s', tone: 'idle' });
    expect(pushIndicator(undefined)).toMatchObject({ val: 'poll 15s', tone: 'idle' });
  });
});
