import { expect, test } from '@playwright/test';

// Visual capture for human review of the design system. Not a pass/fail gate:
// there is no golden image comparison here on purpose.
test.describe.configure({ mode: 'serial' });

const ADMIN = { email: 'e2e-admin@example.test', password: 'e2e-test-password-123456' };

test('capture sign-in and workspace screenshots', async ({ page, context }) => {
  await context.clearCookies();
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await page.waitForTimeout(600);
  await page.screenshot({ path: 'screenshots/signin.png', fullPage: true });

  await page.getByLabel('Email').fill(ADMIN.email);
  await page.getByLabel('Password').fill(ADMIN.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('region', { name: 'Shipments' })).toBeVisible();
  await page.waitForTimeout(2500);
  await page.screenshot({ path: 'screenshots/workspace.png', fullPage: true });

  await page.setViewportSize({ width: 1280, height: 720 });
  await page.waitForTimeout(800);
  await page.screenshot({ path: 'screenshots/workspace-1280x720.png', fullPage: false });
});
