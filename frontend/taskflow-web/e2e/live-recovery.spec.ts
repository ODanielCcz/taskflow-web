import { expect } from '@playwright/test';
import { test } from './live';

test('al recuperar la conexión aparecen los cambios perdidos y se mantiene la página abierta · API real', async ({
  page,
  account,
  request,
  context,
}) => {
  const add = async (title: string) => {
    const response = await request.post('/api/tasks', {
      headers: account.headers,
      data: { title },
    });
    expect(response.status()).toBe(201);
  };
  let greetings = 0;
  let closed = 0;
  page.on('websocket', (socket) => {
    if (new URL(socket.url()).pathname !== '/api/live') return;
    expect(socket.url()).toBe(new URL(page.url()).origin.replace(/^http/, 'ws') + '/api/live');
    socket.on('framereceived', ({ payload }) => {
      if (payload === 'ready') greetings++;
    });
    socket.on('close', () => closed++);
  });
  await account.signIn(page);
  await expect.poll(() => greetings).toBe(1);
  const navigations: string[] = [];
  page.on('request', (r) => {
    if (r.isNavigationRequest()) navigations.push(r.url());
  });
  const task = (name: string) => page.getByRole('button', { name, exact: true });
  await add('Antes del corte');
  await expect(task('Antes del corte')).toBeVisible();
  try {
    await context.setOffline(true);
    await expect.poll(() => closed).toBe(1);
    await add('Creada sin conexión en la otra sesión');
    await expect(task('Creada sin conexión en la otra sesión')).toHaveCount(0);
  } finally {
    await context.setOffline(false);
  }
  await expect.poll(() => greetings).toBe(2);
  await expect(task('Creada sin conexión en la otra sesión')).toBeVisible();
  await add('Después de recuperar la conexión');
  await expect(task('Después de recuperar la conexión')).toBeVisible();
  expect(navigations).toEqual([]);
});

test('si el canal falla se puede actualizar por HTTP sin interrumpir la sesión · API real', async ({
  page,
  account,
  request,
}) => {
  await page.routeWebSocket('**/api/live', (socket) => {
    socket.onMessage(() => socket.close({ code: 1013 }));
  });
  await account.signIn(page);
  const panel = page.getByRole('region', { name: 'Actualizaciones en tiempo real' });
  const status = panel.getByText('Reconectando cambios…', { exact: true });
  await expect(status).toBeVisible({ timeout: 10000 });
  const title = 'Cambio mientras el canal se recupera';
  const response = await request.post('/api/tasks', {
    headers: account.headers,
    data: { title },
  });
  expect(response.status()).toBe(201);
  const task = page.getByRole('button', { name: title, exact: true });
  await expect(task).toHaveCount(0);
  await status.click();
  await panel.getByRole('button', { name: 'Actualizar ahora' }).click();
  await expect(task).toBeVisible();
  await expect(page.getByRole('button', { name: 'Menú de cuenta' })).toBeVisible();
});
