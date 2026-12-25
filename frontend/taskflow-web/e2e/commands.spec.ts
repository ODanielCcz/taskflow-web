import { deskDefaults, loginDemo } from './workspace';
import { test, expect } from '@playwright/test';
test('paleta, filtros, papelera y deshacer en otra vista', async ({ page }) => {
  const t = {
    id: '1',
    title: 'Revisar café',
    status: 'PENDING',
    priority: 'NORMAL',
    tags: ['casa'],
    dueDate: null,
  };
  let removed = false,
    restores = 0;
  await page.route('**/api/**', (r) => {
    const request = r.request(),
      path = new URL(request.url()).pathname;
    const fallback = deskDefaults(path);
    if (fallback) return r.fulfill({ json: fallback });
    if (path === '/api/tasks/1' && request.method() === 'DELETE') {
      removed = true;
      return r.fulfill({ status: 204 });
    }
    if (path === '/api/tasks/1/restore' && request.method() === 'POST') {
      removed = false;
      restores++;
      return r.fulfill({ status: 204 });
    }
    return r.fulfill({
      json: path.endsWith('login')
        ? { accessToken: 'test', refreshToken: 'test' }
        : path.endsWith('/me')
          ? { id: '1', name: 'Daniel' }
          : path.endsWith('/plan')
            ? { subtasks: [] }
            : path.endsWith('/counters')
              ? { total: removed ? 0 : 1, completed: 0, pending: 1, overdue: 0 }
              : {
                  items:
                    removed === new URL(request.url()).searchParams.has('trash') &&
                    new URL(request.url()).searchParams.get('q') !== 'nada'
                      ? [t]
                      : [],
                  hasMore: false,
                },
    });
  });
  await loginDemo(page);
  const row = page.getByRole('button', { name: t.title, exact: true });
  const field = page.getByLabel('Buscar en esta vista');
  await expect(row).toBeVisible();
  await field.fill('nada');
  await page.getByText('Limpiar filtros').click();
  await expect(field).toHaveValue('');
  await expect(row).toBeVisible();
  await page.keyboard.press('Control+k');
  const command = page.getByRole('combobox', { name: 'Buscar comandos' });
  await expect(command).toBeFocused();
  await command.fill('CAFE');
  await command.press('Enter');
  await expect(page.locator('app-detail')).toBeVisible();
  await page.getByLabel('Acciones del panel').click();
  await page.getByRole('menuitem', { name: 'Mover a la papelera' }).click();
  await expect(page.getByText('Tu día está libre')).toBeVisible();
  await page.getByLabel('Abrir paleta de comandos').click();
  await command.fill('tablero');
  await command.press('Enter');
  await expect(page.getByText('Tu tablero está vacío')).toBeVisible();
  await page.getByText('Deshacer', { exact: true }).click();
  await expect(row).toBeVisible();
  expect(restores).toBe(1);
  await page.setViewportSize({ width: 320, height: 568 });
  await page.getByLabel('Abrir paleta de comandos').click();
  await command.fill('xyz');
  await expect(page.locator('.palette-empty')).toHaveText(/Sin coincidencias. Prueba/);
  await expect(page.locator('.palette-empty')).toBeVisible();
  await command.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByLabel('Abrir paleta de comandos').click();
  await command.fill('crear');
  await command.press('Enter');
  await expect(page.locator('[name=title]')).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});
