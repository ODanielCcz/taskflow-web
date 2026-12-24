import { test, expect } from '@playwright/test';
test('las pantallas de acceso caben sin desplazar la ventana', async ({ page }) => {
  for (const path of ['login', 'registro', 'recuperar', 'restablecer', 'verificar']) {
    await page.goto('/' + path);
    await expect(page.locator('form h1')).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    for (const [width, height] of [
      [1528, 724],
      [1366, 600],
      [375, 812],
      [320, 568],
    ] as const) {
      await page.setViewportSize({ width, height });
      expect(
        await page.evaluate(() => [
          document.documentElement.scrollWidth,
          document.documentElement.scrollHeight,
        ]),
        path,
      ).toEqual([width, height]);
    }
  }
});
