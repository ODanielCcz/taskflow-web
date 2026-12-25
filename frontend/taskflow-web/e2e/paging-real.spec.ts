import { expect } from '@playwright/test';
import { test } from './live';

test('Mostrar más conserva la última tarea aunque otra sesión cree una nueva · API real', async ({
  page,
  account,
  request,
}) => {
  const add = async (title: string) => {
    const response = await request.post('/api/tasks', {
      headers: account.headers,
      data: { title },
    });
    expect(response.status()).toBe(201);
  };
  await add('Lectura 0');
  for (let group = 0; group < 6; group++) {
    await Promise.all(Array.from({ length: 5 }, (_, i) => add('Lectura ' + (5 * group + i + 1))));
  }

  await account.signIn(page);
  const tasks = page.getByRole('button', { name: /^Lectura \d+$/ });
  const oldest = page.getByRole('button', { name: 'Lectura 0', exact: true });
  const more = page.getByRole('button', { name: 'Mostrar más', exact: true });
  await expect(tasks).toHaveCount(30);
  await expect(oldest).toHaveCount(0);
  await add('Creada desde otra sesión');

  const continuation = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return url.pathname === '/api/tasks/page' && url.searchParams.has('cursor');
  });
  await more.click();
  const response = await continuation;
  expect(response.status()).toBe(200);
  expect(new URL(response.url()).searchParams.has('page')).toBe(false);
  await expect(tasks).toHaveCount(31);
  await expect(oldest).toBeVisible();
  await expect(more).toHaveCount(0);
});
