import { expect } from '@playwright/test';
import { test } from './live';

const dateAfter = (day: string, delta: number) => {
  const date = new Date(day + 'T12:00:00Z');
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
};

test('calendario, deshacer, recordatorio y repetición semanal · API real', async ({
  page,
  account,
  request,
}) => {
  await page.setViewportSize({ width: 1366, height: 970 });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await account.signIn(page);
  await page.getByRole('link', { name: 'Calendario', exact: true }).click();
  const calendar = page.locator('app-task-calendar');
  const today = (await calendar.locator('[aria-current=date]').getAttribute('data-date'))!;
  const other = dateAfter(today, today.endsWith('-01') ? 1 : -1);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const title = 'Regar la albahaca';
  const { headers } = account;
  const inbox = async () => {
    const result = await request.get('/api/tasks/reminders', { headers });
    expect(result.status()).toBe(200);
    return result.json();
  };
  await page.getByRole('button', { name: /Nueva tarea/ }).click();
  await page.getByLabel('Título', { exact: true }).fill(title);
  await page.getByRole('combobox', { name: /Repetición/ }).selectOption('WEEKLY');
  await button('Guardar').click();
  await button(title).click();
  await expect(page.locator('app-detail')).toContainText('Cada semana');
  const when = page.getByLabel('Fecha y hora del aviso');
  await when.fill(dateAfter(today, 3) + 'T10:15');
  await button('Programar aviso').click();
  await expect(button('Reprogramar')).toBeVisible();
  const [first] = await inbox();
  await when.fill(dateAfter(today, 4) + 'T08:00');
  await button('Reprogramar').click();
  await expect.poll(async () => (await inbox())[0].id).not.toBe(first.id);
  await button('Cerrar panel').click();
  await button('Recordatorios').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText(title);
  await dialog.getByRole('button', { name: 'Cancelar aviso de ' + title }).click();
  await expect(dialog).toContainText('Abre una tarea pendiente');
  await button('Cerrar diálogo').click();
  expect(await inbox()).toEqual([]);

  const grip = page.getByTitle('Arrastrar a otro día');
  const target = calendar.locator('[data-date="' + other + '"]');
  await grip.dragTo(target, { steps: 18 });
  const undo = button('Deshacer cambio de fecha');
  await expect(undo).toBeVisible();
  await expect(button(title)).toHaveCount(0);
  await expect(target).toHaveAccessibleName(/1 tarea$/);
  await undo.click();
  await expect(button(title)).toBeVisible();
  const trigger = page.locator('app-move-date summary');
  await trigger.focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  const date = page.getByLabel('Nuevo vencimiento de ' + title);
  await expect(date).toBeFocused();
  await date.fill(other);
  await date.press('Enter');
  await expect(undo).toBeVisible();
  await expect(target).toHaveAccessibleName(/1 tarea$/);
  await target.click();
  await page.getByRole('checkbox', { name: 'Completar ' + title }).click();
  await expect(
    page.getByText('Tarea completada. Serie actualizada.', { exact: true }),
  ).toBeVisible();
  await expect(undo).toHaveCount(0);
  const pending = await request.get('/api/tasks/page?status=PENDING', { headers });
  expect(pending.status()).toBe(200);
  expect((await pending.json()).items).toMatchObject([
    { title, recurrence: 'WEEKLY', dueDate: dateAfter(other, 7) },
  ]);
  expect(errors).toEqual([]);
});

test('deshacer una fecha rápida conserva la prioridad elegida en el submenú · API real', async ({
  page,
  account,
  request,
}) => {
  const title = 'Preparar la retrospectiva';
  const { headers } = account;
  const created = await request.post('/api/tasks', { headers, data: { title } });
  expect(created.status()).toBe(201);
  const read = async () => {
    const response = await request.get('/api/tasks/page', { headers });
    expect(response.status()).toBe(200);
    return (await response.json()).items[0];
  };
  const initial = await read();
  expect(initial).toMatchObject({ title, priority: 'NORMAL', dueDate: null });

  await account.signIn(page);
  const actions = page.getByRole('button', { name: 'Acciones de ' + title });
  await actions.click();
  await page.getByRole('menuitem', { name: /^Prioridad/ }).hover();
  await page.getByRole('menuitemradio', { name: 'Alta' }).click();
  await expect.poll(read).toMatchObject({ priority: 'HIGH', version: initial.version + 1 });

  await actions.press('Enter');
  await page.getByRole('menuitem', { name: /^Cambiar fecha/ }).press('ArrowRight');
  await page.getByRole('menuitem', { name: /^Mañana/ }).press('Enter');
  const undo = page.getByRole('button', { name: 'Deshacer cambio de fecha' });
  await expect(undo).toBeFocused();
  expect(await read()).toMatchObject({
    priority: 'HIGH',
    version: initial.version + 2,
    dueDate: expect.any(String),
  });
  await undo.press('Enter');
  await expect
    .poll(read)
    .toMatchObject({ priority: 'HIGH', version: initial.version + 3, dueDate: null });
});

test('las preferencias de cuenta se respetan en un segundo navegador · API real', async ({
  account,
  page,
  browser,
  baseURL,
}) => {
  await account.signIn(page);
  await page.getByRole('link', { name: 'Cuenta', exact: true }).click();
  await page.getByText('Preferencias', { exact: true }).click();
  const pick = (name: string, label: string) =>
    page.getByRole('combobox', { name }).selectOption({ label });
  await pick('Zona horaria', 'Pacific/Kiritimati');
  await pick('Primer día de la semana', 'Domingo');
  await pick('Vista inicial', 'Calendario');
  await pick('Tema', 'Claro');
  await page.getByRole('button', { name: 'Guardar preferencias' }).click();
  await expect(page.getByText('Preferencias guardadas')).toBeVisible();
  const second = await browser.newPage({
    baseURL,
    timezoneId: 'Pacific/Honolulu',
    viewport: { width: 390, height: 844 },
  });
  try {
    await account.signIn(second);
    await expect(second).toHaveURL(/\/calendario$/);
    await expect(second.locator('html')).toHaveClass(/light/);
    await second.getByRole('button', { name: 'Menú de cuenta' }).click();
    await second.getByRole('menuitem', { name: 'Modo oscuro', exact: true }).click();
    await expect(second.locator('html')).not.toHaveClass(/light/);
    await second.reload();
    await expect(second.getByRole('heading', { name: 'Calendario', exact: true })).toBeVisible();
    await expect(second.locator('html')).not.toHaveClass(/light/);
    await expect(second.locator('app-task-calendar small').first()).toHaveText('Do');
    const local = await second.evaluate(() =>
      new Intl.DateTimeFormat('sv-SE', { timeZone: 'Pacific/Kiritimati' }).format(new Date()),
    );
    await expect(second.locator('app-task-calendar [aria-current=date]')).toHaveAttribute(
      'data-date',
      local,
    );
    expect(
      await second.locator('.desk .content').evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(1);
  } finally {
    await second.close();
  }
});

test('un borrador sobrevive a recargar sin red y solo se sincroniza una vez · API real', async ({
  account,
  page,
  request,
}) => {
  await account.signIn(page);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await expect(page.locator('app-loading-state')).toHaveCount(0);
  const summary = page.locator('app-offline-panel summary');
  const title = 'Apunte durante el viaje';
  await page.context().setOffline(true);
  try {
    await summary.click();
    await page.getByLabel('Nuevo borrador').fill(title);
    await page.getByRole('button', { name: 'Guardar sin conexión' }).click();
    await expect(page.getByText(title, { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Sin conexión' })).toBeVisible();
    await expect(page.getByText(title, { exact: true })).toBeVisible();
  } finally {
    await page.context().setOffline(false);
  }
  await expect(page.getByRole('button', { name: 'Menú de cuenta' })).toBeVisible();
  await page.waitForURL('**/hoy');
  await expect(summary).toHaveCount(0);
  await expect(page.getByRole('button', { name: title, exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: title, exact: true })).toBeVisible();
  const tasks = await request.get('/api/tasks/page', { headers: account.headers });
  expect((await tasks.json()).items).toMatchObject([{ title }]);
});
