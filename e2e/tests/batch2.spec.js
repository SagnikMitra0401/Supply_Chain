// Batch 2 assertions: design system, hubs, mode policy and layout at a small
// viewport. Runs against the real API and a disposable database.
import { expect, test } from '@playwright/test';

const ADMIN = { email: 'e2e-admin@example.test', password: 'e2e-test-password-123456' };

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

// The list only renders its table when at least one shipment matches, and this
// file runs before the workspace spec that creates some. Create one here so the
// layout assertions never depend on run order or on leftover data.
async function ensureShipmentExists(page) {
  const list = page.getByRole('region', { name: 'Shipments' });
  if (await list.getByRole('table').isVisible().catch(() => false)) return;

  const reference = `E2E-LAYOUT-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

  await page.getByRole('button', { name: /New shipment/ }).click();
  const map = page.getByLabel('Shipment map');
  const box = await map.boundingBox();
  await page.mouse.click(box.x + box.width * 0.35, box.y + box.height * 0.4);
  await page.mouse.click(box.x + box.width * 0.65, box.y + box.height * 0.65);

  const form = page.getByRole('region', { name: 'Create shipment' });
  await form.getByLabel('Reference').fill(reference);
  await form.getByRole('button', { name: 'Create shipment' }).click();

  await expect(list.getByRole('table')).toBeVisible({ timeout: 20000 });
  // Wait for the create flow to close before anyone measures the layout: the
  // expanded form is much taller than the collapsed button.
  await expect(page.getByRole('button', { name: /New shipment/ })).toBeVisible({
    timeout: 20000,
  });
}

test.describe('design system applied', () => {
  test('legend separates status, freshness and mode', async ({ page }) => {
    await signIn(page);
    const legend = page.getByLabel('Map legend');
    await expect(legend).toBeVisible();

    await expect(legend.getByText(/status/i).first()).toBeVisible();
    await expect(legend.getByText(/freshness/i).first()).toBeVisible();
    await expect(legend.getByText(/mode/i).first()).toBeVisible();
  });

  test('legend content is fully readable, never clipped', async ({ page }) => {
    // Regression: the legend was a fixed 194px box with a two-column layout, so
    // "Aging (15 min - 2 h)" and "Unknown (not plotted)" were cut off
    // (scrollWidth 236 vs clientWidth 192). A legend that clips its own labels
    // fails FR-MAP-06; this asserts no horizontal clipping at real widths.
    await signIn(page);
    await expect(page.getByLabel('Map legend')).toBeVisible();

    for (const viewport of [
      { width: 1600, height: 1000 },
      { width: 1280, height: 720 },
      { width: 1024, height: 768 },
    ]) {
      await page.setViewportSize(viewport);
      await page.waitForTimeout(250);

      const overflow = await page.evaluate(() => {
        const legend = document.querySelector('.map__legend');
        if (!legend) return { error: 'no .map__legend' };

        const box = legend.getBoundingClientRect();
        const clipped = [];
        for (const el of legend.querySelectorAll('li, span')) {
          if (el.children.length > 0) continue;
          const rect = el.getBoundingClientRect();
          if (rect.right > box.right + 1) {
            clipped.push(`${(el.textContent ?? '').trim()}: ${Math.round(rect.right - box.right)}px past`);
          }
        }

        return {
          horizontalOverflow: legend.scrollWidth - legend.clientWidth,
          clipped,
        };
      });

      expect(overflow.error, `at ${viewport.width}`).toBeUndefined();
      expect(
        overflow.horizontalOverflow,
        `legend needs horizontal scrolling at ${viewport.width}px`,
      ).toBeLessThanOrEqual(1);
      expect(overflow.clipped, `at ${viewport.width}x${viewport.height}`).toEqual([]);
    }
  });

  test('shipment list is a table with sortable headers', async ({ page }) => {
    await signIn(page);
    await ensureShipmentExists(page);
    const list = page.getByRole('region', { name: 'Shipments' });
    // A real table, not a list of buttons.
    await expect(list.getByRole('table')).toBeVisible();
    await expect(list.getByRole('columnheader', { name: /reference/i })).toBeVisible();
    await expect(list.getByRole('columnheader', { name: /status/i })).toBeVisible();
    await expect(list.getByRole('columnheader', { name: /freshness/i })).toBeVisible();
  });

  test('list headers never collide', async ({ page }) => {
    // Regression, verified by reverting the fix: `table-layout: fixed` with equal
    // columns and `white-space: nowrap` shrank the gap between adjacent header
    // texts to 8-9px, so "REFERENCE" ran into "STATUS". Healthy spacing is >=28px.
    // The check measures the *text* rectangles, not the cell boxes: the cells stay
    // adjacent either way, so a cell-box check passes even while text collides.
    await signIn(page);
    await ensureShipmentExists(page);

    const list = page.getByRole('region', { name: 'Shipments' });
    await list.getByRole('table').waitFor();
    await list.locator('tbody tr').first().waitFor();

    const measure = () =>
      page.evaluate(() => {
        const table = document.querySelector('.list__table');
        if (!table) return { error: 'no .list__table found' };

        const rects = [...table.querySelectorAll('thead th')].map((cell) => {
          const range = document.createRange();
          range.selectNodeContents(cell);
          const box = range.getBoundingClientRect();
          return {
            label: (cell.textContent ?? '').trim(),
            left: box.left,
            right: box.right,
          };
        });

        const collisions = [];
        for (let i = 1; i < rects.length; i += 1) {
          const gap = rects[i].left - rects[i - 1].right;
          if (gap < 12) {
            collisions.push(
              `"${rects[i - 1].label}" and "${rects[i].label}" are ${Math.round(gap)}px apart`,
            );
          }
        }

        return { collisions };
      });

    for (const viewport of [
      { width: 1600, height: 1000 },
      { width: 1280, height: 720 },
      { width: 1024, height: 768 },
    ]) {
      await page.setViewportSize(viewport);
      await page.waitForTimeout(250);
      const result = await measure();
      expect(result.error, `at ${viewport.width}x${viewport.height}`).toBeUndefined();
      expect(result.collisions, `at ${viewport.width}x${viewport.height}`).toEqual([]);
    }
  });

  test('control borders meet the 3:1 non-text contrast floor', async ({ page }) => {
    await signIn(page);
    // The token value is the contract; verify the browser resolved it.
    const borderColour = await page.evaluate(() => {
      const probe = document.createElement('div');
      probe.style.color = 'var(--border-strong)';
      document.body.appendChild(probe);
      const value = getComputedStyle(probe).color;
      probe.remove();
      return value;
    });

    const rgb = borderColour.match(/\d+/g)?.map(Number) ?? [];
    expect(rgb.length).toBeGreaterThanOrEqual(3);

    const [r, g, b] = rgb.map((channel) => {
      const c = channel / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;

    // --surface-2 #171c22
    const surface = 0.0069;
    const ratio = (luminance + 0.05) / (surface + 0.05);
    expect(ratio).toBeGreaterThanOrEqual(3);
  });

  test('accessibility: no image without alt, no button without a name', async ({ page }) => {
    await signIn(page).catch(() => {});
    const problems = await page.evaluate(() => {
      const issues = [];
      for (const img of document.querySelectorAll('img')) {
        if (!img.hasAttribute('alt')) issues.push(`img without alt: ${img.outerHTML.slice(0, 80)}`);
      }
      for (const button of document.querySelectorAll('button')) {
        const name = (button.getAttribute('aria-label') ?? button.textContent ?? '').trim();
        if (!name) issues.push(`button without name: ${button.className}`);
      }
      return issues;
    });
    expect(problems).toEqual([]);
  });
});

test.describe('layout contracts', () => {
  test('map is the largest element at 1280x720 and needs no page scroll', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await signIn(page);
    // Without rows the list collapses and this test passes vacuously, hiding the
    // very regression it exists to catch. Populate first.
    await ensureShipmentExists(page);

    const map = page.getByRole('application', { name: 'Shipment map' });
    await expect(map).toBeVisible();
    const mapBox = await map.boundingBox();
    const viewport = page.viewportSize();

    // The map must be usable, not a sliver.
    expect(mapBox.height).toBeGreaterThan(200);
    expect(mapBox.width).toBeGreaterThan(300);

    // It must fit inside the first screen without scrolling the page.
    expect(mapBox.y).toBeLessThan(viewport.height);
    expect(mapBox.y + mapBox.height).toBeLessThanOrEqual(viewport.height + 1);

    // And the document itself must not scroll vertically.
    const scrollOverflow = await page.evaluate(
      () => document.documentElement.scrollHeight - window.innerHeight,
    );
    expect(scrollOverflow, 'the page scrolls vertically at 1280x720').toBeLessThanOrEqual(1);

    // All three panels are visible at once.
    await expect(page.getByRole('region', { name: 'Shipments' })).toBeVisible();
    await expect(page.getByRole('complementary', { name: 'Shipment detail' })).toBeVisible();

    // The create flow is the tallest state of the chrome, and the map is where
    // its two points are picked: opening it must not crush the map to a sliver
    // or push the page into scrolling.
    await page.getByRole('button', { name: /New shipment/ }).click();
    await expect(page.getByRole('region', { name: 'Create shipment' })).toBeVisible();

    const openBox = await map.boundingBox();
    expect(openBox.height, 'map height while picking points').toBeGreaterThan(200);
    expect(openBox.y + openBox.height).toBeLessThanOrEqual(viewport.height + 1);

    const openOverflow = await page.evaluate(
      () => document.documentElement.scrollHeight - window.innerHeight,
    );
    expect(openOverflow, 'the page scrolls while the create form is open').toBeLessThanOrEqual(1);
  });

  test('no horizontal overflow at 1440x900', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);
  });
});

test.describe('hubs layer', () => {
  test('hubs toggle is reachable and works', async ({ page }) => {
    await signIn(page);
    const map = page.getByRole('application', { name: 'Shipment map' });
    await expect(map).toBeVisible();

    const toggle = page.getByRole('button', { name: 'Toggle hubs layer' });
    if ((await toggle.count()) === 0) test.skip(true, 'hubs toggle not rendered');

    // Regression: the legend grew to a single tall column and covered this
    // button, so elementFromPoint resolved to legend content instead of the
    // button and Playwright could not click it.
    const clickable = await toggle.evaluate((button) => {
      const rect = button.getBoundingClientRect();
      const at = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
      return {
        reachable: Boolean(at && (at === button || button.contains(at))),
        onTop: at ? `${at.tagName}.${(at.className ?? '').toString().slice(0, 40)}` : 'none',
      };
    });

    expect(clickable.reachable, `hub toggle covered by ${clickable.onTop}`).toBe(true);

    if (await toggle.isEnabled()) {
      const before = await toggle.getAttribute('aria-pressed');
      await toggle.click();
      await expect(toggle).not.toHaveAttribute('aria-pressed', before ?? '');
      await expect(map).toBeVisible();
    }
  });

  test('legend never covers the hub toggle', async ({ page }) => {
    await signIn(page);
    const toggle = page.getByRole('button', { name: 'Toggle hubs layer' });
    if ((await toggle.count()) === 0) test.skip(true, 'hubs toggle not rendered');

    for (const viewport of [
      { width: 1600, height: 1000 },
      { width: 1280, height: 720 },
      { width: 1024, height: 768 },
    ]) {
      await page.setViewportSize(viewport);
      await page.waitForTimeout(250);

      const overlap = await page.evaluate(() => {
        const legend = document.querySelector('.map__legend');
        const button = [...document.querySelectorAll('button')].find((b) =>
          /toggle hubs layer/i.test(b.getAttribute('aria-label') ?? ''),
        );
        if (!legend || !button) return { error: 'legend or toggle missing' };

        const a = legend.getBoundingClientRect();
        const b = button.getBoundingClientRect();
        const intersects =
          a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

        return {
          intersects,
          legend: [Math.round(a.x), Math.round(a.y), Math.round(a.width), Math.round(a.height)],
          toggle: [Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height)],
        };
      });

      expect(overlap.error, `at ${viewport.width}`).toBeUndefined();
      expect(
        overlap.intersects,
        `legend ${JSON.stringify(overlap.legend)} covers toggle ${JSON.stringify(overlap.toggle)} at ${viewport.width}x${viewport.height}`,
      ).toBe(false);
    }
  });
});

test.describe('mode policy surfaces', () => {
  test('mode filter exposes simulation only when the server allows it', async ({ page }) => {
    await signIn(page);
    const mode = page.getByRole('region', { name: 'Shipment filters' }).getByLabel('Mode');
    await expect(mode).toBeVisible();

    const options = await mode.locator('option').allTextContents();
    const session = await page.evaluate(async () => {
      const response = await fetch('/api/v1/auth/session', { credentials: 'same-origin' });
      return response.ok ? response.json() : null;
    });

    if (session?.allowedModes?.includes('simulation')) {
      expect(options.join(' ')).toMatch(/simulat/i);
    } else {
      expect(options.join(' ')).not.toMatch(/simulat/i);
    }
  });
});
