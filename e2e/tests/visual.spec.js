import { expect, test } from '@playwright/test';

// Visual capture of the signed-in workspace, for human review of the design.
test('capture workspace screenshots', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Email').fill('e2e-admin@example.test');
  await page.getByLabel('Password').fill('e2e-test-password-123456');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('region', { name: 'Shipments' })).toBeVisible();

  await page.waitForTimeout(2500);
  await page.screenshot({ path: 'screenshots/workspace.png', fullPage: true });

  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await page.screenshot({ path: 'screenshots/signin.png', fullPage: true });
});
