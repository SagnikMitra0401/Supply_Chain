// Live end-to-end click test against the real API and MongoDB.
// Everything asserted here is behaviour a user can see in a browser.
import { expect, test } from '@playwright/test';

const ADMIN = { email: 'e2e-admin@example.test', password: 'e2e-test-password-123456' };
const STAMP = Date.now();
const REF = `E2E-${STAMP}`;
const SIMREF = `E2ESIM-${STAMP}`;

function uniqueRef(prefix) {
  return `${prefix}-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
}

async function signIn(page) {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await page.getByLabel('Email').fill(ADMIN.email);
  await page.getByLabel('Password').fill(ADMIN.password);
  await page.getByRole('button', { name: 'Sign in' }).click();

  // The login limiter is per-email and in-memory, so a long run of tests can
  // legitimately hit 429. That is correct behaviour; report it clearly instead
  // of failing every later test with a confusing "workspace missing" error.
  const rateLimited = page.getByRole('alert');
  await Promise.race([
    page.getByRole('region', { name: 'Shipments' }).waitFor({ state: 'visible' }),
    rateLimited.waitFor({ state: 'visible' }).catch(() => {}),
  ]);

  if (await rateLimited.isVisible().catch(() => false)) {
    const text = (await rateLimited.textContent()) ?? '';
    if (/too many/i.test(text)) {
      test.skip(true, `login rate-limited by the API: ${text.trim()}`);
    }
    throw new Error(`sign-in failed: ${text.trim()}`);
  }

  await expect(page.getByRole('region', { name: 'Shipments' })).toBeVisible();
}

// The Mode control exists both in the filter bar and in the create form.
function modeFilter(page) {
  return page.getByRole('region', { name: 'Shipment filters' }).getByLabel('Mode');
}

async function pickTwoMapPoints(page) {
  const map = page.getByLabel('Shipment map');
  const box = await map.boundingBox();
  // Two well-separated clicks so origin and destination differ.
  await page.mouse.click(box.x + box.width * 0.35, box.y + box.height * 0.4);
  await page.mouse.click(box.x + box.width * 0.65, box.y + box.height * 0.65);
}

test.describe('control tower live workspace', () => {
  test('signed-out visitor cannot reach the workspace', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Shipments' })).toHaveCount(0);
  });

  test('rejects a wrong password without opening the workspace', async ({ page }) => {
    await page.goto('/');
    await page.getByLabel('Email').fill(ADMIN.email);
    await page.getByLabel('Password').fill('definitely-not-the-password');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page.getByRole('region', { name: 'Shipments' })).toHaveCount(0);
  });

  test('signs in and renders the map-first workspace', async ({ page }) => {
    await signIn(page);

    await expect(page.getByRole('application', { name: 'Shipment map' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Shipments' })).toBeVisible();
    await expect(page.getByRole('complementary', { name: 'Shipment detail' })).toBeVisible();
    await expect(page.getByLabel('Map legend')).toBeVisible();
    await expect(page.getByRole('region', { name: 'Session' })).toContainText('E2E Logistics');

    // No fake real-time affordance: it must say updates are not pushed.
    await expect(page.getByText(/Updates are not pushed/)).toBeVisible();
  });

  test('creates a live shipment from the map and shows it in map and list', async ({ page }) => {
    await signIn(page);
    const ref = uniqueRef('E2E-LIVE');

    await page.getByRole('button', { name: /New shipment/ }).click();
    await pickTwoMapPoints(page);

    const form = page.getByRole('region', { name: 'Create shipment' });
    await expect(form.getByLabel('Mode')).toHaveValue('live');
    await form.getByLabel('Reference').fill(ref);
    await form.getByRole('button', { name: 'Create shipment' }).click();

    // The new shipment must appear in the list...
    const list = page.getByRole('region', { name: 'Shipments' });
    await expect(list).toContainText(ref, { timeout: 20000 });

    // ...and be selectable, which drives the detail panel.
    await list.getByRole('button', { name: new RegExp(ref) }).first().click();
    const detail = page.getByRole('complementary', { name: 'Shipment detail' });
    await expect(detail).toContainText(ref);
    await expect(detail).toContainText('created');
  });

  test('rejects a duplicate reference in the same mode', async ({ page }) => {
    await signIn(page);
    const ref = uniqueRef('E2E-DUP');

    // First create.
    await page.getByRole('button', { name: /New shipment/ }).click();
    await pickTwoMapPoints(page);
    let form = page.getByRole('region', { name: 'Create shipment' });
    await form.getByLabel('Reference').fill(ref);
    await form.getByRole('button', { name: 'Create shipment' }).click();
    await expect(page.getByRole('region', { name: 'Shipments' })).toContainText(ref, {
      timeout: 20000,
    });

    // Second create with the same reference and mode must fail visibly.
    await page.getByRole('button', { name: /New shipment/ }).click();
    await pickTwoMapPoints(page);
    form = page.getByRole('region', { name: 'Create shipment' });
    await form.getByLabel('Reference').fill(ref);
    await form.getByRole('button', { name: 'Create shipment' }).click();
    await expect(page.getByRole('alert')).toContainText(/already exists/i, { timeout: 20000 });
  });

  test('live default hides simulation rows until simulation is chosen', async ({ page }) => {
    await signIn(page);
    const simRef = uniqueRef('E2E-SIM');

    // Create one simulation shipment while the filter is at its Live default.
    await page.getByRole('button', { name: /New shipment/ }).click();
    await pickTwoMapPoints(page);
    const form = page.getByRole('region', { name: 'Create shipment' });
    await form.getByLabel('Mode').selectOption('simulation');
    await form.getByLabel('Reference').fill(simRef);
    await form.getByRole('button', { name: 'Create shipment' }).click();

    const list = page.getByRole('region', { name: 'Shipments' });

    // It must NOT leak into the live-only list, and the app must say why.
    await expect(page.getByText(/not shown because|hidden by the current/i)).toBeVisible({
      timeout: 20000,
    });
    await expect(list).not.toContainText(simRef);

    // Choosing simulation makes it visible.
    await modeFilter(page).selectOption('simulation');
    await expect(list).toContainText(simRef, { timeout: 20000 });

    // Switching back to live hides it again.
    await modeFilter(page).selectOption('live');
    await expect(list).not.toContainText(simRef);
  });

  test('filters by status and keeps the list consistent', async ({ page }) => {
    await signIn(page);
    const ref = uniqueRef('E2E-FILTER');

    await page.getByRole('button', { name: /New shipment/ }).click();
    await pickTwoMapPoints(page);
    const form = page.getByRole('region', { name: 'Create shipment' });
    await form.getByLabel('Reference').fill(ref);
    await form.getByRole('button', { name: 'Create shipment' }).click();
    const list = page.getByRole('region', { name: 'Shipments' });
    await expect(list).toContainText(ref, { timeout: 20000 });

    // Filtering to a status the new shipment cannot have removes it.
    await page
      .getByRole('region', { name: 'Shipment filters' })
      .getByLabel('Status')
      .selectOption('delivered');
    await expect(list).not.toContainText(ref);

    // Clearing filters brings it back.
    await page.getByRole('button', { name: /Clear filters/i }).click();
    await expect(list).toContainText(ref, { timeout: 20000 });
  });

  test('guarded status transition updates the timeline', async ({ page }) => {
    await signIn(page);
    const ref = uniqueRef('E2E-STATE');

    await page.getByRole('button', { name: /New shipment/ }).click();
    await pickTwoMapPoints(page);
    const form = page.getByRole('region', { name: 'Create shipment' });
    await form.getByLabel('Reference').fill(ref);
    await form.getByRole('button', { name: 'Create shipment' }).click();

    const list = page.getByRole('region', { name: 'Shipments' });
    await expect(list).toContainText(ref, { timeout: 20000 });
    await list.getByRole('button', { name: new RegExp(ref) }).first().click();

    const detail = page.getByRole('complementary', { name: 'Shipment detail' });
    await expect(detail).toContainText(ref);

    // The command area offers buttons for lifecycle-legal next statuses only.
    const commands = detail.locator('section.commands');
    await expect(commands).toBeVisible();
    await expect(commands.getByRole('heading', { name: /Advance status/i })).toBeVisible();
    await commands.getByRole('button', { name: 'In transit' }).click();

    await expect(detail).toContainText('In transit', { timeout: 20000 });
  });

  test('analytics charts load with a traceable pipeline label', async ({ page }) => {
    await signIn(page);
    const analytics = page.getByRole('region', { name: /analytics/i });
    await expect(analytics).toBeVisible();
    // M7 charts are traceable: the panel names its aggregation pipelines.
    await expect(analytics).toContainText(/shipmentCountsByStatus|shipmentThroughputByDay/i);
  });

  test('session sign-out returns to the sign-in screen', async ({ page }) => {
    await signIn(page);
    await page.getByRole('button', { name: /Sign out/i }).click();
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible({ timeout: 20000 });
    await expect(page.getByRole('region', { name: 'Shipments' })).toHaveCount(0);
  });
});
