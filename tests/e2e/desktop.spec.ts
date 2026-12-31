import { expect, test } from '@playwright/test';

test.use({
  reducedMotion: 'reduce',
  timezoneId: 'America/New_York',
  viewport: { width: 1920, height: 900 },
});

test.beforeEach(async ({ page }) => {
  await page.route('https://api.open-meteo.com/**', (route) => route.abort());
});

test('the exported HTML alias opens one restorable document and keeps its query and fragment', async ({ page }) => {
  // The dev server has no .html aliases. Serve the same document under its export filename.
  await page.route('**/pomodoro.html?**', async (route) => {
    const url = new URL(route.request().url());
    url.pathname = '/pomodoro';
    await route.continue({ url: url.href });
  });
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto('/pomodoro.html?from=blog#timer');
  await expect(page).toHaveURL('/pomodoro?from=blog#timer');
  const task = page.getByRole('button', { name: 'Pomodoro challenge', exact: true });
  await expect(task).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Minimize Pomodoro challenge' }).click();
  await expect(page.locator('#page-window')).toBeHidden();
  await task.click();
  await expect(page.locator('#page-window')).toBeVisible();
  expect(errors).toEqual([]);
});

test.describe('static post discovery', () => {
  test.use({ javaScriptEnabled: false });

  test('the home page links to an index of posts with public metadata', async ({ page, request }) => {
    const origin = 'https://xleepy.github.io';
    await page.goto('/');
    await page.getByRole('link', { name: 'Recent Posts', exact: true }).click();
    await expect(page).toHaveURL('/posts');

    const sitemap = await (await request.get('/sitemap.xml')).text();
    const robots = await (await request.get('/robots.txt')).text();
    expect(robots).toContain(`Sitemap: ${origin}/sitemap.xml`);
    const links = page.locator('.win98-file-link');
    const paths = await links.evaluateAll((items) => items.map((item) => item.getAttribute('href')));
    expect(paths).toEqual(expect.arrayContaining(['/holidays', '/pomodoro']));
    for (const path of ['/posts', ...paths]) {
      expect(sitemap).toContain(`<loc>${origin}${path}</loc>`);
    }

    await page.getByRole('link', { name: 'Pomodoro challenge' }).click();
    const canonical = `${origin}/pomodoro`;
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', canonical);
    await expect(page.locator('meta[property="og:url"]')).toHaveAttribute('content', canonical);
    await expect(page.locator('meta[property="og:type"]')).toHaveAttribute('content', 'article');
    await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /Pomodoro/);
  });
});

test('Recent Posts opens by URL and stays available beside a running timer', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-weather', /.+/);
  const shortcut = page.getByRole('link', { name: 'Recent Posts', exact: true });
  const explorer = page.locator('#recent-posts-window');
  await shortcut.click();
  await expect(page).toHaveURL('/posts');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-weather', /.+/);
  await expect(explorer).toBeVisible();
  await explorer.getByRole('link', { name: 'Pomodoro challenge' }).click();
  await expect(page).toHaveURL('/pomodoro');
  await expect(explorer).toBeVisible();
  await page.getByRole('button', { name: 'Start focus time' }).click();
  await shortcut.click();
  await expect(explorer).toHaveAttribute('data-active', 'true');
  await expect(page).toHaveURL('/pomodoro');
  await explorer.getByRole('button', { name: 'Close Recent Posts' }).click();
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL('/posts');
  await explorer.getByRole('link', { name: 'Close Recent Posts' }).click();
  await expect(page).toHaveURL('/');
  await expect(explorer).toHaveCount(0);
});

test('Paint fits the mobile workspace and preserves ink across maximize and restore', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-weather', /.+/);
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await page.getByRole('button', { name: /Paint Draw/ }).click();
  const maximize = page.getByRole('button', { name: 'Maximize Paint' });
  await page.locator('#paint-window .win98-resize-handle').hover();
  await page.mouse.down();
  await expect(maximize).toBeDisabled();
  await page.mouse.up();
  await expect(maximize).toBeEnabled();
  await page.setViewportSize({ width: 375, height: 667 });

  const canvas = page.locator('.paint-canvas');
  const pane = page.locator('.paint-canvas-scroll');
  await expect(canvas).toBeVisible();
  const fits = () => pane.evaluate((element) =>
    element.scrollWidth === element.clientWidth && element.scrollHeight === element.clientHeight,
  );
  expect(await fits()).toBe(true);
  const drawing = () => canvas.evaluate((element: HTMLCanvasElement) => element.toDataURL());
  const blank = await drawing();
  await canvas.click({ position: { x: 10, y: 10 } });
  const ink = await drawing();
  expect(ink).not.toBe(blank);
  // Next's dev indicator overlaps the mobile title bar. Use the keyboard for these controls.
  await maximize.press('Enter');
  await expect(page.locator('#paint-window')).toHaveCSS('width', '375px');
  await expect(page.locator('#paint-window .win98-resize-handle')).toHaveCount(0);
  expect(await fits()).toBe(true);
  await page.getByRole('button', { name: 'Restore Paint' }).press('Enter');
  await expect(page.locator('#paint-window .win98-resize-handle')).toBeVisible();
  expect(await drawing()).toBe(ink);
});

test('city frames pause only while maximized Paint covers the background', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 650 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/');
  const city = page.locator('canvas');
  await expect(city).toHaveJSProperty('width', 900);

  // Follow the original WebGL context across window changes, including minimize and restore.
  const draws = await city.evaluateHandle((canvas: HTMLCanvasElement) => {
    const gl = canvas.getContext('webgl2')!;
    const clear = gl.clear.bind(gl);
    let count = 0;
    gl.clear = (mask) => {
      count += 1;
      clear(mask);
    };
    return () => count;
  });
  const drawCount = () => draws.evaluate((read) => read());
  async function expectDrawing() {
    const before = await drawCount();
    await expect.poll(drawCount).toBeGreaterThan(before + 6);
  }
  async function expectPaused() {
    // Let the final requested frame drain, then require a quiet interval spanning ~12 frames.
    await expect.poll(async () => {
      const before = await drawCount();
      await page.waitForTimeout(500);
      return await drawCount() - before;
    }).toBe(0);
  }

  await expectDrawing();
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await page.getByRole('button', { name: /Paint Draw/ }).click();
  await expectDrawing();
  await page.getByRole('button', { name: 'Maximize Paint' }).press('Enter');
  await expectPaused();
  await page.evaluate(() => document.documentElement.style.setProperty('--safe-area-left', '20px'));
  await expect(page.locator('#paint-window')).toHaveCSS('width', '880px');
  await expectDrawing();
  await page.evaluate(() => document.documentElement.style.removeProperty('--safe-area-left'));
  await expect(page.locator('#paint-window')).toHaveCSS('width', '900px');
  await expectPaused();
  // On a short desktop the shortcuts can make the page scroll below maximized Paint.
  await page.setViewportSize({ width: 900, height: 240 });
  await page.evaluate(() => window.scrollTo(0, 40));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  await expectDrawing();
  await page.evaluate(() => window.scrollTo(0, 0));
  await expectPaused();
  await page.setViewportSize({ width: 900, height: 650 });
  await expectPaused();
  await page.getByRole('button', { name: 'Minimize Paint' }).press('Enter');
  await expectDrawing();
  await page.getByRole('button', { name: 'Paint', exact: true }).click();
  await expectPaused();
  await page.getByRole('button', { name: 'Close Paint' }).press('Enter');
  await expectDrawing();
});
