import { expect, test } from '@playwright/test';

test.use({ reducedMotion: 'reduce', timezoneId: 'Europe/Prague' });

test('the city demo replays a group, a bench and a café on manual steps', async ({ page }) => {
  await page.route('https://api.open-meteo.com/**', (route) => route.abort());
  await page.goto('/');
  await page.getByText(/^Общение жителей · сейчас/).click();
  await page.getByRole('button', { name: 'Запустить пример встреч' }).click();
  const clock = page.getByText(/^Город 4470 ·/);
  await expect(clock).toHaveText('Город 4470 · 0 с');

  const step = page.getByRole('button', { name: '+5 с', exact: true });
  for (let i = 0; i < 4; i++) {
    await step.click();
  }
  await expect(clock).toHaveText('Город 4470 · 20 с');
  await expect(page.getByText('0.5 с · Разговор на остановке · №9, №8 и №10')).toBeVisible();
  await expect(page.getByText('9.5 с · Разговор на скамейке · №1 и №12')).toBeVisible();
  await expect(page.getByText('Разговор в кафе · №4 и №6 · друзья')).toBeVisible();

  const focus = page.getByRole('combobox', { name: 'Фокус' });
  await page.getByRole('button', { name: 'Рассмотреть', exact: true }).click();
  await expect(focus).toHaveValue('resident');
  for (const label of ['Кафе', 'Лавка', 'Поляна']) {
    await focus.selectOption({ label });
    await expect(clock).toHaveText('Город 4470 · 20 с');
  }
  await page.getByRole('button', { name: 'Начать заново' }).click();
  await expect(clock).toHaveText('Город 4470 · 0 с');
  await expect(page.getByText('Разговор в кафе · №4 и №6 · друзья')).toHaveCount(0);
});
