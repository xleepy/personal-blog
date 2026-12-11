import { expect, test } from '@playwright/test';

test.use({ reducedMotion: 'reduce' });

test.beforeEach(async ({ page }) => {
  await page.route('https://api.open-meteo.com/**', (route) => route.abort());
  await page.clock.setFixedTime('2026-03-01T10:00:00Z');
});

test('the calendar starts in the Netherlands and regional holidays are opt-in', async ({ page }) => {
  await page.route('https://openholidaysapi.org/Countries', (route) => route.fulfill({
    json: [
      { isoCode: 'DE', name: [{ language: 'EN', text: 'Germany' }] },
      { isoCode: 'NL', name: [{ language: 'EN', text: 'Netherlands' }] },
    ],
  }));

  function holiday(date: string, text: string, nationwide: boolean) {
    return {
      id: date,
      startDate: date,
      endDate: date,
      name: [{ language: 'EN', text }],
      nationwide,
    };
  }

  await page.route('https://openholidaysapi.org/PublicHolidays?**', (route) => {
    const country = new URL(route.request().url()).searchParams.get('countryIsoCode');
    if (country === 'NL') {
      return route.fulfill({ json: [holiday('2026-04-27', "King's Day", true)] });
    }
    return route.fulfill({
      json: [
        holiday('2026-01-01', "New Year's Day", true),
        holiday('2026-01-06', 'Epiphany', false),
      ],
    });
  });

  await page.goto('/holidays');
  const country = page.getByRole('combobox', { name: 'Country' });
  const regional = page.getByRole('checkbox', { name: 'Include regional holidays' });
  const entries = page.getByRole('list', { name: 'Public holidays' }).getByRole('listitem');
  await expect(country).toHaveValue('NL');
  await expect(regional).not.toBeChecked();
  await expect(entries).toHaveText([/King's Day$/]);

  await country.selectOption('DE');
  await expect(entries).toHaveText([/New Year's Day$/]);
  await regional.check();
  await expect(entries).toHaveText([/New Year's Day$/, /Epiphany \(regional\)$/]);
  await regional.uncheck();
  await expect(entries).toHaveText([/New Year's Day$/]);
});

test('Pomodoro gives one long break after four focus sessions and starts a new cycle', async ({ page }) => {
  await page.goto('/pomodoro');
  const stage = page.getByRole('heading', { name: /^Session \d of 4/ });
  const countdown = page.getByRole('heading', { name: /^\d\d:\d\d$/ });
  const skip = page.getByRole('button', { name: 'Skip stage' });

  for (let session = 1; session <= 4; session++) {
    await expect(stage).toHaveText(`Session ${session} of 4 (focus time)`);
    await expect(countdown).toHaveText('25:00');
    await page.getByRole('button', { name: 'Start focus time' }).click();
    await expect(skip).toBeVisible();
    await page.clock.setFixedTime(Date.UTC(2026, 2, 1, 10, session * 25));

    const breakLabel = session === 4 ? 'long break' : 'short break';
    const breakTime = session === 4 ? '20:00' : '05:00';
    await expect(stage).toHaveText(`Session ${session} of 4 (${breakLabel})`);
    await expect(countdown).toHaveText(breakTime);
    await page.getByRole('button', { name: `Start ${breakLabel}` }).click();
    await skip.click();
  }

  await expect(stage).toHaveText('Session 1 of 4 (focus time)');
  await expect(countdown).toHaveText('25:00');
});
