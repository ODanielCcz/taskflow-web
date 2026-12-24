import { loginDemo, mockWorkspace } from './workspace';
import { expect, test } from '@playwright/test';

test('la edición conserva el borrador y el destino aunque cambie el filtro', async ({ page }) => {
  await mockWorkspace(page, ['Original']);
  const writes: string[] = [];
  await page.route(/\/api\/tasks(?:\/.*)?$/, (route) => {
    const request = route.request();
    if (request.method() === 'GET') return route.fallback();
    const { pathname } = new URL(request.url());
    writes.push(request.method() + ' ' + pathname);
    return route.fulfill({ status: 409, json: { detail: 'La tarea ha cambiado.' } });
  });
  await loginDemo(page);
  await page.getByRole('button', { name: 'Acciones de Original' }).click();
  await page.getByRole('menuitem', { name: 'Editar tarea' }).click();
  const title = page.getByLabel('Título');
  await title.fill('Mi borrador');
  await page.getByLabel('Buscar en esta vista').fill('otro');
  await expect(page.locator('app-row')).toHaveCount(0);
  await expect(page.locator('app-loading-state')).toHaveCount(0);
  await expect(title).toHaveValue('Mi borrador');
  await page.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByText('La tarea ha cambiado.')).toBeVisible();
  expect(writes).toEqual(['PUT /api/tasks/1']);
  await expect(title).toHaveValue('Mi borrador');
});

test('no lleva el texto de una subtarea a otra tarea al cambiar el panel', async ({ page }) => {
  await mockWorkspace(page, ['Vuelo', 'Hotel']);
  await loginDemo(page);
  await page.getByRole('button', { name: 'Vuelo', exact: true }).click();
  const title = page.getByLabel('Nueva subtarea');
  await title.fill('Elegir asiento');
  await page.getByRole('button', { name: 'Hotel', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Hotel' })).toBeVisible();
  await expect(title).toHaveValue('');
});

test('al pasar al editor de otra tarea descarta todos los campos del borrador anterior', async ({
  page,
}) => {
  await mockWorkspace(page, ['Vuelo', 'Hotel']);
  await loginDemo(page);
  const edit = async (name: string) => {
    await page.getByRole('button', { name: 'Acciones de ' + name }).click();
    await page.getByRole('menuitem', { name: 'Editar tarea' }).click();
  };
  await edit('Vuelo');
  const description = page.getByLabel('Descripción');
  await description.fill('Solo del vuelo');
  await page.getByRole('combobox', { name: 'Prioridad', exact: true }).selectOption('HIGH');
  await page.getByRole('button', { name: /Vencimiento/ }).click();
  await page.getByRole('button', { name: 'Mañana', exact: true }).click();
  await edit('Hotel');
  await expect(page.getByLabel('Título')).toHaveValue('Hotel');
  await expect(description).toHaveValue('');
  await expect(page.getByRole('combobox', { name: 'Prioridad', exact: true })).toHaveValue(
    'NORMAL',
  );
  await expect(page.locator('[name=date]')).toHaveValue('');
});
