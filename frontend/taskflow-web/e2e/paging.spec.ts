import { deskDefaults, loginDemo } from './workspace';
import { test, expect } from '@playwright/test';
test('consulta páginas bajo demanda y encuentra tareas fuera de la primera página', async ({
  page,
}) => {
  const tasks = Array.from({ length: 31 }, (_, i) => ({
    id: String(i + 1),
    title: 'Pendiente ' + (i + 1),
    priority: 'NORMAL',
    status: 'PENDING',
    tags: [],
    dueDate: new Date().toLocaleDateString('sv-SE'),
  }));
  const pages: number[] = [];
  let counters = 0;
  await page.route('**/api/**', (r) => {
    const { pathname, searchParams } = new URL(r.request().url());
    const fallback = deskDefaults(pathname);
    if (fallback) return r.fulfill({ json: fallback });
    if (pathname.endsWith('/login')) return r.fulfill({ json: { accessToken: 'demo' } });
    if (pathname.endsWith('/me')) return r.fulfill({ json: { id: '1', name: 'Daniel' } });
    if (pathname.endsWith('/counters')) {
      counters++;
      return r.fulfill({ json: { total: 31, today: 31, pending: 31, completed: 0, overdue: 0 } });
    }
    if (pathname.endsWith('/plan')) return r.fulfill({ json: { subtasks: [] } });
    if (pathname !== '/api/tasks/page') return r.abort();
    const q = searchParams.get('q');
    const index = Number(searchParams.get('page'));
    if (!q) pages.push(index);
    return r.fulfill({
      json: {
        items: q
          ? tasks.filter((t) => t.title.includes(q))
          : tasks.slice(index * 30, index * 30 + 30),
        hasMore: !q && !index,
      },
    });
  });
  await loginDemo(page);
  const more = page.getByText('Mostrar más', { exact: true });
  await expect(more).toBeVisible();
  expect(pages).toEqual([0]);
  await page.keyboard.press('Control+k');
  const input = page.getByRole('combobox', { name: 'Buscar comandos' });
  await input.fill('Pendiente 31');
  await page.getByRole('option', { name: /Pendiente 31/ }).click();
  await expect(page.locator('app-detail')).toContainText('Pendiente 31');
  await more.click();
  await expect(page.getByRole('button', { name: 'Pendiente 31', exact: true })).toBeVisible();
  await expect(more).toHaveCount(0);
  expect(pages).toEqual([0, 1]);
  expect(counters).toBe(1);
});
