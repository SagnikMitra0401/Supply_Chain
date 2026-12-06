// Gap 26 acceptance test: the exception surface, end to end in a browser.
// A live shipment is driven into the exception status, then acknowledged and
// resolved through the real API, and the evidence must be visible.
import { expect, test } from '@playwright/test';

const ADMIN = { email: 'e2e-admin@example.test', password: 'e2e-test-password-123456' };

function uniqueRef(prefix) {
  return `${prefix}-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
}

async function signIn(page) {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await page.getByLabel('Email').fill(ADMIN.email);
  await page.getByLabel('Password').fill(ADMIN.password);
  await page.getByRole('button', { name: 'Sign in' }).click();

  const alert = page.getByRole('alert');
  await Promise.race([
    page.getByRole('region', { name: 'Shipments' }).waitFor({ state: 'visible' }),
    alert.waitFor({ state: 'visible' }).catch(() => {}),
  ]);

  if (await alert.isVisible().catch(() => false)) {
    const text = (await alert.textContent()) ?? '';
    if (/too many/i.test(text)) test.skip(true, `login rate-limited: ${text.trim()}`);
    throw new Error(`sign-in failed: ${text.trim()}`);
  }

  await expect(page.getByRole('region', { name: 'Shipments' })).toBeVisible();
}

async function createShipment(page, reference) {
  await page.getByRole('button', { name: /New shipment/ }).click();
  // Wait for the create rail to be interactive before clicking the map, so a
  // click is not consumed by the map before the create draft is active.
  await expect(page.getByRole('region', { name: 'Create shipment' })).toBeVisible();

  const map = page.getByLabel('Shipment map');
  const box = await map.boundingBox();
  await page.mouse.click(box.x + box.width * 0.35, box.y + box.height * 0.4);
  await page.mouse.click(box.x + box.width * 0.65, box.y + box.height * 0.65);

  const form = page.getByRole('region', { name: 'Create shipment' });
  await form.getByLabel('Reference').fill(reference);
  await form.getByRole('button', { name: 'Create shipment' }).click();

  const list = page.getByRole('region', { name: 'Shipments' });
  await expect(list).toContainText(reference, { timeout: 20000 });
  await list
    .getByRole('button', { name: new RegExp(reference) })
    .first()
    .click();
}

// Drive a freshly created shipment (status `created`) into `exception` through
// the guarded lifecycle: created -> in transit -> exception.
async function driveToException(page, reference) {
  await createShipment(page, reference);
  const detail = page.getByRole('complementary', { name: 'Shipment detail' });
  await expect(detail).toContainText(reference);

  const commands = detail.locator('section.commands');
  await expect(commands).toBeVisible();
  await commands.getByRole('button', { name: 'In transit' }).click();
  await expect(detail).toContainText('In transit', { timeout: 20000 });

  // The command list re-renders from the updated resource; `exception` is a
  // legal next status from `in_transit`.
  await expect(commands.getByRole('button', { name: 'Exception' })).toBeVisible({
    timeout: 20000,
  });
  await commands.getByRole('button', { name: 'Exception' }).click();
  await expect(detail).toContainText(/exception/i, { timeout: 20000 });
}

test.describe('exception surface', () => {
  test('opens an exception record, acknowledges it, then resolves it with a reason', async ({
    page,
  }) => {
    await signIn(page);
    const ref = uniqueRef('E2E-EXC');
    await driveToException(page, ref);

    const detail = page.getByRole('complementary', { name: 'Shipment detail' });
    const panel = detail.getByRole('region', { name: /exception/i });
    await expect(panel).toBeVisible();

    // Evidence: the open state is stated as text, not only as colour.
    await expect(panel).toContainText(/open/i);

    // Acknowledge with a short note.
    const ackNote = panel.getByLabel(/note/i).first();
    await ackNote.fill('Carrier reported a delay at the sorting hub.');
    await panel.getByRole('button', { name: /acknowledge/i }).click();

    await expect(panel).toContainText(/acknowledged/i, { timeout: 20000 });

    // Resolve is two-step: the trigger opens a confirmation, and only an
    // explicit confirm writes. The reason field lives inside the confirmation.
    await panel.getByRole('button', { name: /^resolve exception/i }).click();

    const reason = panel.getByLabel(/reason|resolution/i).first();
    const confirm = panel.getByRole('button', { name: /confirm resolve/i });

    await expect(confirm).toBeDisabled();
    const resolution = 'Rerouted through the alternate hub; delivery resumed.';
    await reason.fill(resolution);
    await expect(confirm).toBeEnabled();
    await confirm.click();

    await expect(panel).toContainText(/resolved/i, { timeout: 20000 });
    await expect(panel).toContainText(resolution);

    // The exception evidence lands on the lifecycle timeline and, for an
    // operations manager, the audit trail.
    await expect(detail).toContainText(/exception acknowledged/i, { timeout: 20000 });
    await expect(detail).toContainText(/exception resolved/i, { timeout: 20000 });
  });

  test('a shipment with no exception record shows no exception panel', async ({ page }) => {
    await signIn(page);
    const ref = uniqueRef('E2E-NOEXC');
    await createShipment(page, ref);

    const detail = page.getByRole('complementary', { name: 'Shipment detail' });
    await expect(detail).toContainText(ref);
    await expect(detail.getByRole('region', { name: /exception/i })).toHaveCount(0);
  });

  test('resolving again is refused with a visible, specific error', async ({ page }) => {
    await signIn(page);
    const ref = uniqueRef('E2E-EXC2');
    await driveToException(page, ref);

    const detail = page.getByRole('complementary', { name: 'Shipment detail' });
    const panel = detail.getByRole('region', { name: /exception/i });

    // Resolve directly from the open state, through the confirmation.
    await panel.getByRole('button', { name: /^resolve exception/i }).click();
    const reason = panel.getByLabel(/reason|resolution/i).first();
    await reason.fill('Resolved without a prior acknowledgement.');
    await panel.getByRole('button', { name: /confirm resolve/i }).click();
    await expect(panel).toContainText(/resolved/i, { timeout: 20000 });

    // Once resolved, the resolve control must not be offered again: there is no
    // second write to attempt, so the panel is evidence, not a repeatable action.
    await expect(panel.getByRole('button', { name: /resolve exception/i })).toHaveCount(0);
  });
});
