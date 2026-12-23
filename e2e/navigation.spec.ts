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
    if (path.endsWith('/page')) await pending;
    if (path.endsWith('/plan') && r.request().method() === 'PUT') {
      saved = r.request().postDataJSON().dueDate;
      return r.fulfill({ status: 204 });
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
              : path.endsWith('/tasks')
                ? { id: '3' }
                : { items: [row, { ...row, id: '2', dueDate: tomorrow }], hasMore: false },
    });
  });
  await p.goto('/login');
  await p.fill('[name=email]', 'demo@example.com');
  await p.fill('#clave', 'demo');
  await p.click('button[type=submit]');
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
  await expect(p.getByRole('dialog')).toBeInViewport({ ratio: 1 });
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
