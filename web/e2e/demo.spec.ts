import { expect, test } from '@playwright/test';

test('a flag change reaches the open shop without a reload', async ({ page, context }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Try the live demo' }).click();
  await expect(page.getByRole('heading', { name: 'Flags' })).toBeVisible();

  const opening = context.waitForEvent('page');
  await page.getByRole('link', { name: 'Open the sample shop' }).click();
  const shop = await opening;
  await expect(shop.getByText('Connected.')).toBeVisible();

  // Only Berlin gets express delivery.
  await expect(shop.getByText('Express delivery:')).toBeVisible();
  await shop.getByLabel('Noah, Hamburg').check();
  await expect(shop.getByText('Standard delivery')).toBeVisible();

  const sale = page.getByRole('switch', { name: 'winter-sale in Production' });
  await sale.click();
  await expect(shop.getByText('Winter sale')).toBeVisible({ timeout: 1_500 });
  await sale.click();
  await expect(shop.getByText('Winter sale')).toBeHidden({ timeout: 1_500 });

  // Noah is outside 25% but inside 60%.
  await expect(shop.getByText('step 1 of 3')).toBeVisible();
  await page.getByRole('link', { name: 'one-page-checkout' }).click();
  await page.getByLabel('Share of users').fill('60');
  await page.getByRole('button', { name: 'Save to Production' }).click();
  await expect(shop.getByText('One-page checkout')).toBeVisible({ timeout: 1_500 });

  await page.getByRole('link', { name: 'History' }).click();
  await expect(page.getByText('Rollout from 25% to 60%')).toBeVisible();
});

test('the shop keeps its last flags when its key is replaced', async ({ page, context }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Try the live demo' }).click();
  await page.getByRole('switch', { name: 'winter-sale in Production' }).click();
  const link = page.getByRole('link', { name: 'Open the sample shop' });
  const shop = await context.newPage();
  await shop.goto((await link.getAttribute('href'))!);
  await expect(shop.getByText('Winter sale')).toBeVisible();

  await page.getByRole('link', { name: 'Connect an app' }).click();
  await page.getByRole('button', { name: 'Replace key' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Replace key' }).click();
  await expect(shop.getByText('doesn’t work any more')).toBeVisible();
  await expect(shop.getByText('Winter sale')).toBeVisible();

  await page.getByRole('button', { name: 'Leave demo' }).click();
  await expect(page.getByRole('button', { name: 'Try the live demo' })).toBeVisible();
});
