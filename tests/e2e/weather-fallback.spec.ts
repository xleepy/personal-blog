import { expect, test } from '@playwright/test';

const forecastEndpoint = 'https://api.open-meteo.com/v1/forecast';
const deviceLocation = { latitude: 48.15, longitude: 17.11 };
const pragueLocation = { latitude: 50.0755, longitude: 14.4378 };

function isForecastUrl(url: URL) {
  return url.origin + url.pathname === forecastEndpoint;
}

function readCoordinates(url: URL) {
  return {
    latitude: Number(url.searchParams.get('latitude')),
    longitude: Number(url.searchParams.get('longitude')),
  };
}

test.use({ geolocation: deviceLocation, permissions: ['geolocation'] });

test('draws snow after the device forecast fails with 503 and Prague succeeds', async ({ page }) => {
  const forecasts: { latitude: number; longitude: number; status: number }[] = [];
  page.on('response', (response) => {
    const url = new URL(response.url());
    if (isForecastUrl(url)) {
      forecasts.push({ ...readCoordinates(url), status: response.status() });
    }
  });

  await page.route(isForecastUrl, async (route) => {
    const { latitude, longitude } = readCoordinates(new URL(route.request().url()));
    if (latitude === deviceLocation.latitude && longitude === deviceLocation.longitude) {
      await route.fulfill({ status: 503, json: { error: true } });
      return;
    }
    if (latitude !== pragueLocation.latitude || longitude !== pragueLocation.longitude) {
      await route.abort();
      return;
    }

    await route.fulfill({
      json: {
        utc_offset_seconds: 3600,
        current: {
          temperature_2m: -3,
          weather_code: 73,
          relative_humidity_2m: 78,
          wind_speed_10m: 20,
          cloud_cover: 95,
          precipitation: 1,
          interval: 3600,
        },
      },
    });
  });

  // At 1 mm/h, Snow draws 720 instances of a circle with eight triangles.
  await page.addInitScript(({ indicesPerFlake, flakeCount }) => {
    const draw = WebGL2RenderingContext.prototype.drawElementsInstanced;
    WebGL2RenderingContext.prototype.drawElementsInstanced = function (mode, count, type, offset, instances) {
      draw.call(this, mode, count, type, offset, instances);
      const isSnowDraw = mode === this.TRIANGLES && count === indicesPerFlake && instances === flakeCount;
      if (isSnowDraw && this.canvas instanceof HTMLCanvasElement) {
        this.canvas.toggleAttribute('data-test-snow-drawn', true);
      }
    };
  }, { indicesPerFlake: 8 * 3, flakeCount: 720 });

  await page.goto('/');

  await expect(page.getByRole('status', { name: '-3°C · Snow · Prague fallback' })).toBeVisible();
  expect(forecasts).toEqual([
    { ...deviceLocation, status: 503 },
    { ...pragueLocation, status: 200 },
  ]);
  await expect(page.locator('canvas[data-test-snow-drawn]'), 'snowflakes are submitted to WebGL').toBeVisible();
});
