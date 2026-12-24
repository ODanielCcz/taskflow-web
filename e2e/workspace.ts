import type { Page } from '@playwright/test';

export function deskDefaults(path: string) {
  if (path === '/api/users/me/preferences')
    return {
      timeZone: null,
      firstDayOfWeek: 1,
      initialView: 'hoy',
      theme: 'dark',
      inAppNotifications: true,
      emailNotifications: false,
    };
  if (['/api/projects', '/api/tags', '/api/tasks/reminders'].includes(path)) return [];
  return undefined;
}

export async function loginDemo(page: Page) {
  await page.goto('/login');
  await page.fill('[name=email]', 'demo@example.com');
  await page.fill('#clave', 'demo');
  await page.getByRole('button', { name: 'Entrar' }).click();
}

// Datos de presentación para los casos que no modifican tareas.
export async function mockWorkspace(page: Page, titles: string[], month = {}) {
  const plan = { category: null, tags: [], dueDate: null, priority: 'NORMAL' };
  const items = titles.map((title, i) => ({
    id: String(i + 1),
    title,
    status: 'PENDING',
    description: null,
    ...plan,
  }));
  const total = items.length;
  const counters = {
    today: total,
    total,
    pending: total,
    upcoming: 0,
    completed: 0,
    overdue: 0,
    trash: 0,
    priorities: { HIGH: 0, NORMAL: total, LOW: 0 },
  };
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const { pathname, searchParams } = new URL(request.url());
    if (pathname.endsWith('/login')) return route.fulfill({ json: { accessToken: 'test' } });
    if (request.method() !== 'GET') return route.abort();
    if (pathname.endsWith('/me')) return route.fulfill({ json: { id: '1', name: 'Ana' } });
    const fallback = deskDefaults(pathname);
    if (fallback) return route.fulfill({ json: fallback });
    if (pathname.endsWith('/plan')) return route.fulfill({ json: { plan, subtasks: [] } });
    if (pathname.endsWith('/counters')) return route.fulfill({ json: counters });
    if (pathname.endsWith('/month')) return route.fulfill({ json: month });
    if (pathname.endsWith('/page')) {
      const q = searchParams.get('q') ?? '';
      const matches = items.filter((item) => item.title.includes(q));
      return route.fulfill({ json: { items: matches, hasMore: false } });
    }
    return route.abort();
  });
}
