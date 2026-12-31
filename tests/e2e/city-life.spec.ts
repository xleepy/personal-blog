import { expect, test } from '@playwright/test';

test.use({ reducedMotion: 'reduce', timezoneId: 'Europe/Prague' });

test('a missing WebGL context leaves a usable desktop with the CSS sky', async ({ page }) => {
  await page.route('https://api.open-meteo.com/**', (route) => route.abort());
  await page.addInitScript(() => {
    const canvas = HTMLCanvasElement.prototype;
    canvas.getContext = new Proxy(canvas.getContext, {
      apply(getContext, element, args) {
        if (args[0] === 'webgl2') {
          document.documentElement.dataset.webgl = 'unavailable';
          return null;
        }
        return Reflect.apply(getContext, element, args);
      },
    });
  });
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-webgl', 'unavailable');
  await expect(page.locator('canvas')).toHaveCount(0);
  await expect(page.locator('body > div[aria-hidden="true"]').filter({ visible: true }).first())
    .toHaveCSS('background-image', /linear-gradient/);
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.locator('#start-menu')).toBeVisible();
});

test('Start works while shaders are pending and reduced motion gets its first frame', async ({ page }) => {
  await page.route('https://api.open-meteo.com/**', (route) => route.abort());
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(() => {
    const gl = WebGL2RenderingContext.prototype;
    // Hold the completion signal even if the driver has already cached the shaders.
    const completion = 0x91B1;
    gl.getExtension = new Proxy(gl.getExtension, {
      apply(getExtension, context, args) {
        if (args[0] === 'KHR_parallel_shader_compile') {
          return { COMPLETION_STATUS_KHR: completion };
        }
        return Reflect.apply(getExtension, context, args);
      },
    });
    const getParameter = gl.getProgramParameter;
    gl.getProgramParameter = function (program, parameter) {
      if (parameter === completion) {
        document.documentElement.dataset.compiling = 'true';
        return document.documentElement.dataset.release === 'true';
      }
      return getParameter.call(this, program, parameter);
    };
    const draw = gl.drawElementsInstanced;
    gl.drawElementsInstanced = function (...args) {
      draw.apply(this, args);
      if (this.getParameter(this.DRAW_FRAMEBUFFER_BINDING) === null) {
        document.documentElement.dataset.drawn = 'true';
      }
    };
  });
  await page.goto('/');
  const root = page.locator('html');
  await expect(root).toHaveAttribute('data-compiling', 'true');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.locator('#start-menu')).toBeVisible();
  await expect(root).not.toHaveAttribute('data-drawn', 'true');
  await root.evaluate((element) => element.setAttribute('data-release', 'true'));
  await expect(root).toHaveAttribute('data-drawn', 'true');
  expect(errors).toEqual([]);
});

test.describe('high-density screens', () => {
  test.use({ deviceScaleFactor: 2, viewport: { width: 390, height: 844 } });

  test('the city fits the viewport at full resolution before and after rotation', async ({ page }) => {
    await page.route('https://api.open-meteo.com/**', (route) => route.abort());
    await page.goto('/');
    const canvas = page.locator('canvas');

    async function expectCitySize(width: number, height: number) {
      await expect(canvas).toHaveJSProperty('width', width * 2);
      await expect(canvas).toHaveJSProperty('height', height * 2);
      await expect.poll(() => canvas.boundingBox()).toEqual({ x: 0, y: 0, width, height });
    }

    await expectCitySize(390, 844);
    await page.setViewportSize({ width: 844, height: 390 });
    await expectCitySize(844, 390);
  });
});

test('the city demo replays meetings on manual steps and resumes at normal speed', async ({ page }) => {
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
  await expect(page.getByText(/Чтение в саду .*Партия в шахматы .*Уличный музыкант/)).toBeVisible();
  await expect(page.getByText('0.5 с · Разговор на остановке · №9, №8 и №10')).toBeVisible();
  await expect(page.getByText('9.5 с · Разговор на скамейке · №1 и №12')).toBeVisible();
  await expect(page.getByText('Разговор в кафе · №4 и №6 · друзья')).toBeVisible();

  const focus = page.getByRole('combobox', { name: 'Фокус' });
  await page.getByRole('button', { name: 'Рассмотреть', exact: true }).click();
  await expect(focus).toHaveValue('resident');
  for (const label of ['Кафе', 'Лавка', 'Поляна', 'Чтение', 'Шахматы', 'Музыка и мяч']) {
    await focus.selectOption({ label });
    await expect(clock).toHaveText('Город 4470 · 20 с');
  }
  await page.getByRole('button', { name: 'Начать заново' }).click();
  await expect(clock).toHaveText('Город 4470 · 0 с');
  await expect(page.getByText('Разговор в кафе · №4 и №6 · друзья')).toHaveCount(0);

  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const speed = page.getByRole('combobox', { name: 'Скорость города' });
  await expect(speed).toHaveValue('0');
  await speed.selectOption('1');
  await expect(clock).toHaveText(/^Город 4470 · [1-9]\d* с$/);
  const messages = await page.consoleMessages();
  expect(messages.map((message) => message.text())).not.toContainEqual(expect.stringContaining('THREE.Clock:'));
});

test('a visit can be inspected at the door and followed inside', async ({ page }) => {
  await page.route('https://api.open-meteo.com/**', (route) => route.abort());
  await page.goto('/');
  await page.getByText(/^Общение жителей · сейчас/).click();
  await page.getByRole('button', { name: 'Запустить пример встреч' }).click();
  await page.getByRole('spinbutton', { name: /Номер города/ }).fill('531021');
  await page.getByRole('button', { name: 'Начать заново' }).click();
  const step = page.getByRole('button', { name: '+5 с', exact: true });
  for (let i = 0; i < 10; i++) {
    await step.click();
  }
  await expect(page.getByText('Разговор у подъезда · №12 и №4 · друзья')).toBeVisible();
  await page.getByRole('button', { name: 'Рассмотреть', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'Фокус' })).toHaveValue('resident');
  await step.click();
  await expect(page.getByText(/№12 · Студент · в гостях у №4/)).toBeVisible();
  await expect(page.getByText('Привычное место · фруктовая лавка')).toBeVisible();
});
