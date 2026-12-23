import { test, expect } from '@playwright/test';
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
  await p.route('**/api/**', (r) => {
    const path = new URL(r.request().url()).pathname;
    if (path.endsWith('/1/plan') && r.request().method() === 'PUT') {
      tasks[0].priority = r.request().postDataJSON().priority;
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

  await p.goto('/login');
  await p.fill('[name=email]', 'demo@example.com');
  await p.fill('#clave', 'demo');
  await p.click('button[type=submit]');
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
  await p.getByLabel('Menú de cuenta').click();
  await item('Modo claro').click();
  await expect(p.locator('html')).toHaveClass(/light/);
  await p.getByLabel('Menú de cuenta').click();
  await p.locator('h1').click();
  await expect(p.getByRole('menu')).toHaveCount(0);
  await p.locator('nav a[href="/tablero"]').click();
  await trigger.click();
  await expect(item('Editar tarea')).toBeInViewport({ ratio: 1 });
  expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});
