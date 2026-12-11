import { expect, test } from '@playwright/test';

test.use({ geolocation: { latitude: 48.15, longitude: 17.11 }, permissions: ['geolocation'] });

test('revoking location switches the taskbar and city to Prague without a reload', async ({ context, page }) => {
  const latitudes: number[] = [];
  await page.route('https://api.open-meteo.com/v1/forecast?**', async (route) => {
    const latitude = Number(new URL(route.request().url()).searchParams.get('latitude'));
    latitudes.push(latitude);
    const prague = latitude === 50.0755;
    await route.fulfill({
      json: {
        current: {
          temperature_2m: prague ? 8 : 20,
          weather_code: prague ? 61 : 0,
          relative_humidity_2m: 70,
          wind_speed_10m: 10,
        },
      },
    });
  });
  await page.goto('/');
  await expect(page.getByRole('status', { name: '20°C · Clear' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-weather', 'clear');

  await context.clearPermissions();
  await expect(page.getByRole('status', { name: '8°C · Rain · Prague fallback' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-weather', 'rain');
  expect(latitudes).toEqual([48.15, 50.0755]);
});
