import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium, expect as check } from '@playwright/test';
import { account, inbox, verify } from './local-accounts.mjs';

const expect = check.configure({ timeout: 25000 });
const baseURL = 'http://127.0.0.1:' + Number(process.env.TASKFLOW_TEST_WEB_PORT || 4200);

test('dos sesiones reales cambian de permisos durante una edición', async (t) => {
  await inbox('messages');
  const owner = await account(t, 'Responsable');
  const guest = await account(t, 'Invitada');
  const name = 'Proyecto de lectura';
  const title = 'Revisar el primer capítulo';
  const { id } = await owner.call('projects', 201, 'POST', { name });
  const task = await owner.call('tasks', 201, 'POST', { title, plan: { projectId: id } });
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  const browser = await chromium.launch(
    executablePath ? { executablePath } : { channel: 'chrome' },
  );
  t.after(() => browser.close());
  const admin = await browser.newPage({ baseURL });
  const reader = await browser.newPage({ baseURL, viewport: { width: 390, height: 844 } });
  const errors = [];
  for (const page of [admin, reader]) {
    page.on('pageerror', (error) => errors.push(error.message));
    page.setDefaultTimeout(45000);
  }
  const button = (page, name) => page.getByRole('button', { name, exact: true });
  const projects = (page) => page.getByRole('link', { name: 'Proyectos', exact: true }).click();
  const members = button(admin, 'Miembros de ' + name);
  await owner.signIn(admin);
  await projects(admin);
  await members.click();
  const dialog = admin.getByRole('dialog');
  await dialog.getByLabel('Correo electrónico').fill(guest.email);
  await dialog.getByLabel('Permiso de la invitación').selectOption('VIEWER');
  await button(dialog, 'Invitar').click();
  await expect(dialog.getByText(guest.email)).toBeVisible();
  await button(dialog, 'Cerrar diálogo').click();

  await verify(guest);
  await guest.signIn(reader);
  await projects(reader);
  await button(reader, 'Aceptar invitación de ' + name).click();
  await reader.getByRole('link', { name: 'Ver tareas de ' + name }).click();
  const checkbox = reader.getByRole('checkbox', { name: 'Completar ' + title });
  await expect(checkbox).toBeDisabled();
  await expect(reader.getByText('Solo lectura', { exact: true })).toBeVisible();
  await expect(reader.getByRole('button', { name: /Nueva tarea/ })).toHaveCount(0);
  await expect(button(reader, 'Acciones de ' + title)).toHaveCount(0);
  await members.click();
  await button(dialog, 'Permitir editar a Invitada').click();
  await expect(button(dialog, 'Dejar en solo lectura a Invitada')).toBeVisible();
  await reader.reload();
  await expect(checkbox).toBeEnabled();
  await button(reader, 'Acciones de ' + title).click();
  await reader.getByRole('menuitem', { name: 'Editar tarea' }).click();
  await reader.getByLabel('Título', { exact: true }).fill('Cambio pendiente de guardar');

  admin.once('dialog', (event) => event.accept());
  await button(dialog, 'Retirar acceso a Invitada').click();
  await expect(button(dialog, 'Retirar acceso a Invitada')).toHaveCount(0);
  await expect(dialog.getByText('Responsable (tú)', { exact: false })).toBeVisible();
  const denied = reader.waitForResponse(
    (response) =>
      response.url().endsWith('/api/tasks/' + task.id) && response.request().method() === 'PUT',
  );
  await button(reader, 'Guardar').click();
  assert.equal((await denied).status(), 404);
  await expect(reader.locator('aside')).toHaveCount(0);
  await expect(button(reader, title)).toHaveCount(0);
  assert.deepEqual((await guest.call('tasks/page')).items, []);
  assert.deepEqual((await guest.call('activity')).items, []);
  assert.equal((await owner.call('tasks/' + task.id)).title, title);
  assert.deepEqual(errors, []);
});
