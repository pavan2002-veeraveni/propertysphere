import { test, expect } from '@playwright/test';

test.describe('PropertySphere Live Chrome E2E Flows', () => {
  test('Public home page, map, and listings search render live data', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('PropertySphere Marketplace')).toBeVisible();
    await expect(page.getByText('The Barton Creek Residences').first()).toBeVisible({ timeout: 10_000 });

    await page.goto('/listings');
    await expect(page.getByText('Advanced Filters')).toBeVisible();
    await expect(page.getByText('Sunlit 1BR Suite at Barton Creek Residences').first()).toBeVisible({ timeout: 10_000 });
  });

  test('Login validation + Owner Portal renders live PostgreSQL portfolio & FastAPI analytics', async ({ page }) => {
    await page.goto('/login');
    await page.getByRole('button', { name: 'Sign In' }).click();
    await expect(page.getByText('Enter a valid email address')).toBeVisible();

    await page.getByRole('button', { name: 'Owner', exact: true }).click();
    await page.getByRole('button', { name: 'Sign In' }).click();

    await page.waitForURL('**/owner', { timeout: 15_000 });
    await expect(page.getByText('Property Owner Portal')).toBeVisible();
    await expect(page.getByText('Portfolio Occupancy')).toBeVisible();
    await expect(page.getByText('Engine: fastapi-live')).toBeVisible({ timeout: 10_000 });

    await page.getByRole('button', { name: 'Properties', exact: true }).click();
    await expect(page.getByText('The Barton Creek Residences')).toBeVisible();
  });

  test('Active Tenant logs in and sees live active lease and rent schedules', async ({ page }) => {
    await page.goto('/login');
    await page.getByRole('button', { name: 'Active Tenant', exact: true }).click();
    await page.getByRole('button', { name: 'Sign In' }).click();

    await page.waitForURL('**/tenant', { timeout: 15_000 });
    await expect(page.getByText('PS-2026-0001')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText('Rent Schedules & Payments')).toBeVisible();
  });
});
