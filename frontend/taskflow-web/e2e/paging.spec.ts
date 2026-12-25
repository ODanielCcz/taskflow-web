import { deskDefaults, loginDemo, mockWorkspace } from './workspace';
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

test('Mostrar más usa el cursor y continúa por número si la página siguiente lo omite', async ({
  page,
}) => {
  const titles = ['Comprar billetes', 'Reservar alojamiento', 'Preparar maleta'];
  const tasks = titles.map((title, index) => ({
    id: String(index + 1),
    title,
    description: null,
    priority: 'NORMAL',
    status: 'PENDING',
    category: null,
    tags: [],
    dueDate: null,
  }));
  const cursor = 'siguiente+/=&%23';
  const requests: Record<string, string>[] = [];
  await mockWorkspace(page, titles);
  await page.route('**/api/tasks/page?*', (route) => {
    const { searchParams } = new URL(route.request().url());
    requests.push(Object.fromEntries(searchParams));
    if (requests.length === 1)
      return route.fulfill({ json: { items: [tasks[0]], hasMore: true, nextCursor: cursor } });
    if (requests.length === 2)
      return route.fulfill({ json: { items: [tasks[0], tasks[1]], hasMore: true } });
    return route.fulfill({ json: { items: [tasks[2]], hasMore: false } });
  });
  await loginDemo(page);
  const more = page.getByRole('button', { name: 'Mostrar más', exact: true });
  await more.press('Enter');
  await expect(
    page.getByRole('button', { name: 'Reservar alojamiento', exact: true }),
  ).toBeVisible();
  await more.click();
  for (const name of titles)
    await expect(page.getByRole('button', { name, exact: true })).toBeVisible();
  await expect(more).toHaveCount(0);
  const agenda = requests[0]?.['agenda'];
  expect(agenda).toBeTruthy();
  expect(requests).toEqual([
    { agenda, page: '0', size: '30' },
    { agenda, cursor, size: '30' },
    { agenda, page: '2', size: '30' },
  ]);
});
