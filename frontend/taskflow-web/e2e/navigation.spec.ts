import { deskDefaults, loginDemo, mockWorkspace } from './workspace';
import { test, expect } from '@playwright/test';
test('carga, navegación con contadores y vencimiento sin desfase', async ({ page: p }) => {
  const today = await p.evaluate(() => new Date().toLocaleDateString('sv-SE'));
  const tomorrow = await p.evaluate(() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return d.toLocaleDateString('sv-SE');
  });
  const row = {
    title: 'Prueba',
    id: '1',
    priority: 'NORMAL',
    tags: [],
    status: 'PENDING',
    dueDate: today,
  };
  let release!: () => void;
  const pending = new Promise<void>((done) => (release = done));
  let saved = '';
  await p.route('**/api/**', async (r) => {
    const path = new URL(r.request().url()).pathname;
    const fallback = deskDefaults(path);
    if (fallback) return r.fulfill({ json: fallback });
    if (path.endsWith('/page')) await pending;
    if (path.endsWith('/tasks') && r.request().method() === 'POST') {
      saved = r.request().postDataJSON().plan.dueDate;
      return r.fulfill({ status: 201, json: { id: '3' } });
    }
    await r.fulfill({
      json: path.endsWith('login')
        ? { accessToken: 'test', refreshToken: 'test' }
        : path.endsWith('me')
          ? { id: '1', name: 'Daniel' }
          : path.endsWith('/counters')
            ? { today: 1, trash: 0, upcoming: 1, total: 2, pending: 2, completed: 0, overdue: 0 }
            : path.endsWith('/trash')
              ? []
              : { items: [row, { ...row, id: '2', dueDate: tomorrow }], hasMore: false },
    });
  });
  await loginDemo(p);
  await expect(p.locator('app-loading-state')).toBeVisible();
  release();
  await p.getByLabel('Expandir menú').click();
  const badge = (path: string) => p.locator('nav a[href="/' + path + '"] .nav-count');
  await expect(badge('hoy')).toHaveText('1');
  await expect(badge('tareas')).toHaveText('2');
  await expect(badge('papelera')).toHaveText('0');
  await p.getByLabel('Buscar en esta vista').fill('xyz');
  await expect(badge('tareas')).toHaveText('2');
  await p.locator('nav a[href="/proximas"]').click();
  await expect(badge('proximas')).toHaveText('1');
  await p.getByRole('button', { name: /Nueva tarea/ }).click();
  await p.fill('[name=title]', 'Ejemplo');
  const picker = p.locator('app-date-picker .trigger');
  await expect(p.locator('[name=date]')).toHaveValue(tomorrow);
  await picker.click();
  await p.keyboard.press('PageDown');
  await p.keyboard.press('Escape');
  await expect(p.locator('[name=date]')).toHaveValue(tomorrow);
  await picker.click();
  await p.getByRole('button', { name: 'Sin fecha', exact: true }).click();
  await expect(p.locator('[name=date]')).toHaveValue('');
  await p.setViewportSize({ width: 320, height: 568 });
  await picker.click();
  await expect(p.getByRole('dialog', { name: 'Elegir vencimiento' })).toBeInViewport({ ratio: 1 });
  await p.getByRole('button', { name: 'Hoy', exact: true }).click();
  await picker.click();
  await expect(p.locator('[data-date][tabindex="0"]')).toBeFocused();
  await p.keyboard.press('ArrowRight');
  await p.keyboard.press('Enter');
  await expect(p.locator('[name=date]')).toHaveValue(tomorrow);
  await p.getByText('Guardar', { exact: true }).click();
  await expect.poll(() => saved).toBe(tomorrow);
  expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});

test('el calendario identifica la fecha seleccionada y los contadores por día', async ({
  page,
}) => {
  const today = await page.evaluate(() => new Date().toLocaleDateString('sv-SE'));
  const day = new Date(today + 'T12:00:00').toLocaleDateString('es-MX', { dateStyle: 'long' });
  await mockWorkspace(page, [], { [today]: 2 });
  await loginDemo(page);
  await page.getByRole('link', { name: 'Calendario' }).click();
  await expect(page.getByRole('button', { name: day + ', 2 tareas', pressed: true })).toBeVisible();
  await page.getByRole('button', { name: 'Mes siguiente' }).click();
  await expect(page.locator('.calendar [aria-pressed="true"]')).toHaveText('1');
});

test('al cambiar de día solo consulta los datos afectados del calendario', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2028, 1, 27, 12));
  await mockWorkspace(page, [], { '2028-02-29': 2 });
  await loginDemo(page);
  await page.getByRole('link', { name: 'Calendario' }).click();
  const leapDay = page.locator('.calendar [data-date="2028-02-29"]');
  await expect(leapDay).toHaveAccessibleName(/2 tareas/);
  const requests: string[] = [];
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith('/api/tasks/')) requests.push(path);
  });
  await leapDay.click();
  await expect(leapDay).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.desk app-empty-state')).toBeVisible();
  expect(requests).toEqual(['/api/tasks/page']);
  await page.getByRole('button', { name: 'Mes siguiente' }).click();
  await expect(page.locator('.calendar [data-date="2028-03-01"]')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.locator('.desk app-empty-state')).toBeVisible();
  expect(requests.slice(1).sort()).toEqual(['/api/tasks/month', '/api/tasks/page']);
});

test('al volver tras medianoche actualiza Hoy y conserva el borrador abierto', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2028, 1, 28, 23, 59, 55));
  await mockWorkspace(page, []);
  await loginDemo(page);
  const create = page.getByRole('button', { name: /Nueva tarea/ }).first();
  await create.click();
  const date = page.locator('[name=date]');
  await expect(date).toHaveValue('2028-02-28');
  await page.clock.setFixedTime(new Date(2028, 1, 29, 0, 1));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(date).toHaveValue('2028-02-28');
  await page.getByRole('button', { name: 'Cancelar' }).click();
  await create.click();
  await expect(date).toHaveValue('2028-02-29');
  await expect(page.locator('.desk-date')).toContainText('29');
});
