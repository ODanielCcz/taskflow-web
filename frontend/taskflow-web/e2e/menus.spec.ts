import { deskDefaults, loginDemo, mockWorkspace } from './workspace';
import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.routeWebSocket('**/api/live', (ws) => ws.onMessage(() => ws.send('ready')));
});

test('el cruce diagonal hacia Prioridad conserva el submenú y detenerse en otra acción lo cierra', async ({
  page,
}) => {
  const start = new Date(2028, 1, 27, 12);
  await page.clock.install({ time: start });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await mockWorkspace(page, ['Revisar el plan']);
  await loginDemo(page);
  await page.getByRole('button', { name: 'Acciones de Revisar el plan' }).click();
  const priority = page.getByRole('menuitem', { name: /^Prioridad Normal$/ });
  const sibling = page.getByRole('menuitem', { name: 'Mover a la papelera' });
  const low = page.getByRole('menuitemradio', { name: 'Baja' });
  await expect(priority).toBeVisible();
  await priority.hover();
  await expect(low).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('menuitemradio', { name: 'Normal' })).toBeChecked();
  const row = await sibling.boundingBox();
  const target = await low.boundingBox();
  if (!row || !target) throw Error('Se esperaban las dos columnas del menú');
  const left = target.x < row.x;
  expect(left ? target.x + target.width : row.x + row.width).toBeLessThanOrEqual(
    left ? row.x : target.x,
  );

  await page.clock.pauseAt(new Date(start.getTime() + 60_000));
  const crossCorner = (inset = 10) =>
    page.mouse.move(left ? row.x + inset : row.x + row.width - inset, row.y + 4);
  await crossCorner();
  await page.clock.runFor(100);
  await crossCorner(5);
  await page.clock.runFor(100);
  await expect(low).toBeVisible();
  await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2);
  await page.clock.runFor(250);
  await expect(low).toBeVisible();
  await crossCorner();
  await page.clock.runFor(160);
  await expect(low).toHaveCount(0);
  await expect(sibling).toBeVisible();
});

test('las flechas navegan por las prioridades y Escape devuelve el foco por nivel', async ({
  page,
}) => {
  await mockWorkspace(page, ['Revisar el plan']);
  await loginDemo(page);
  const trigger = page.getByRole('button', { name: 'Acciones de Revisar el plan' });
  const priority = page.getByRole('menuitem', { name: /^Prioridad Normal$/ });
  await trigger.press('Enter');
  await expect(priority).toHaveAttribute('aria-haspopup', 'menu');
  await priority.press('ArrowRight');
  await expect(page.getByRole('menuitemradio', { name: 'Alta' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitemradio', { name: 'Normal' })).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(priority).toBeFocused();
  await priority.press('Enter');
  await page.keyboard.press('Escape');
  await expect(priority).toBeFocused();
  await expect(page.getByRole('menuitemradio')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
});

test('acciones de tareas y cuenta con teclado, ratón y pantalla estrecha', async ({ page: p }) => {
  const date = (d: number) => new Date(Date.now() + d * 86400000).toLocaleDateString('sv-SE');
  const tasks = [
    'Revisar la API',
    'Diseñar el login',
    'Estudiar Angular',
    'Comprar café',
    'Actualizar el README',
  ].map((title, i) => ({
    id: String(i + 1),
    title,
    dueDate: date(i ? 0 : -1),
    priority: 'NORMAL',
    status: i === 4 ? 'COMPLETED' : 'PENDING',
    description: 'Comprobar el inicio de sesión.',
    category: 'Trabajo',
    tags: [],
  }));
  let theme = 'dark';
  await p.route('**/api/**', (r) => {
    const path = new URL(r.request().url()).pathname;
    if (path === '/api/users/me/preferences/theme') {
      expect(r.request().method()).toBe('PATCH');
      expect(r.request().postDataJSON()).toEqual({ theme: 'light' });
      theme = r.request().postDataJSON().theme;
    }
    if (path.startsWith('/api/users/me/preferences')) {
      return r.fulfill({ json: { ...deskDefaults('/api/users/me/preferences'), theme } });
    }
    const fallback = deskDefaults(path);
    if (fallback) return r.fulfill({ json: fallback });
    if (path.endsWith('/1/priority') && r.request().method() === 'PATCH') {
      const task = tasks.find(({ id }) => id === '1');
      if (!task) return r.fulfill({ status: 404 });
      task.priority = r.request().postDataJSON().priority;
      return r.fulfill({ status: 204 });
    }
    return r.fulfill({
      json: path.endsWith('login')
        ? { accessToken: 'test', refreshToken: 'test' }
        : path.endsWith('me')
          ? { name: 'Daniel', id: '1' }
          : path.endsWith('plan')
            ? {
                subtasks: ['Probar el registro', 'Validar el token'].map((title, id) => ({
                  title,
                  id,
                  done: false,
                })),
              }
            : path.endsWith('settings')
              ? { email: 'demo@example.com', verified: true }
              : path.endsWith('sessions')
                ? []
                : path.endsWith('counters')
                  ? { total: 5, completed: 1, pending: 4, overdue: 1 }
                  : { items: tasks, hasMore: false },
    });
  });

  await loginDemo(p);
  const trigger = p.getByRole('button', { name: 'Acciones de Revisar la API' });
  const item = (name: string) => p.getByRole('menuitem', { name, exact: true });
  await trigger.focus();
  await p.keyboard.press('Enter');
  await expect(item('Ver detalles')).toBeFocused();
  await p.keyboard.press('ArrowDown');
  await expect(item('Editar tarea')).toBeFocused();
  await p.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await p.getByText('Revisar la API', { exact: true }).click({ button: 'right' });
  await item('Ver detalles').click();
  await expect(p.locator('app-detail')).toBeVisible();
  await p.getByLabel('Acciones del panel').click();
  await item('Editar tarea').click();
  await expect(p.locator('[name=title]')).toBeFocused();
  await p.getByText('Cancelar').click();
  await p.getByLabel('Cerrar panel').click();
  await p.setViewportSize({ width: 320, height: 568 });
  await p.emulateMedia({ reducedMotion: 'reduce' });
  await trigger.click();
  const high = p.getByRole('menuitemradio', { name: 'Alta' });
  await expect(high).toBeInViewport({ ratio: 1 });
  await high.click();
  await expect(p.locator('.entry').first()).toContainText('Alta');
  await p.getByRole('button', { name: /Menú de cuenta de/ }).click();
  await item('Modo claro').click();
  await expect(p.locator('html')).toHaveClass(/light/);
  await p.getByRole('button', { name: /Menú de cuenta de/ }).click();
  await p.locator('h1').click();
  await expect(p.getByRole('menu')).toHaveCount(0);
  await p.locator('nav a[href="/tablero"]').click();
  await trigger.click();
  await expect(item('Editar tarea')).toBeInViewport({ ratio: 1 });
  expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});
