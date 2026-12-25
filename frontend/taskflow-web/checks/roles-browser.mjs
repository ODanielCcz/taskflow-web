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
  const received = [];
  reader.on('websocket', (socket) => {
    if (socket.url() === baseURL.replace(/^http/, 'ws') + '/api/live')
      socket.on('framereceived', ({ payload }) => received.push(payload));
  });
  await verify(guest);
  await guest.signIn(reader);
  await projects(reader);
  await expect.poll(() => received.includes('ready'), { timeout: 8000 }).toBe(true);
  await owner.signIn(admin);
  await projects(admin);
  await members.click();
  const dialog = admin.getByRole('dialog');
  await dialog.getByLabel('Correo electrónico').fill(guest.email);
  await dialog.getByLabel('Permiso de la invitación').selectOption('VIEWER');
  await button(dialog, 'Invitar').click();
  await expect(dialog.getByText(guest.email)).toBeVisible();
  await button(dialog, 'Cerrar diálogo').click();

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
  const created = await owner.call('tasks', 201, 'POST', {
    title: 'Segunda tarea',
    plan: { projectId: id },
  });
  const path = 'tasks/' + created.id;
  await expect(button(reader, 'Segunda tarea')).toBeVisible();
  // Measure from the HTTP write through Angular's coalescing window to the visible row.
  // Synchronize each observation with a distinct title, independently of the transport timing.
  const visible = [];
  for (let n = 0; n < 25; n++) {
    const label = 'Revisión compartida ' + n;
    const start = performance.now();
    await owner.call(path + '/title', 204, 'PATCH', { title: label });
    await reader.waitForFunction(
      ({ id, text }) => {
        const row = document.querySelector('app-row button[data-task-id="' + CSS.escape(id) + '"]');
        return row?.checkVisibility() && row.innerText.trim() === text;
      },
      { id: created.id, text: label },
    );
    if (n >= 5) visible.push(performance.now() - start);
  }
  visible.sort((a, b) => a - b);
  const at = (q) => visible[Math.ceil(q * visible.length) - 1].toFixed(2);
  t.diagnostic(
    `Fila visible en Chromium · 20 cambios · p50 ${at(0.5)} ms · p95 ${at(0.95)} ms · máximo ${at(1)} ms`,
  );
  await owner.call(path + '/title', 204, 'PATCH', { title: 'Tarea revisada' });
  await expect(button(reader, 'Tarea revisada')).toBeVisible();
  await owner.call(path + '/complete', 204, 'PATCH');
  await expect(reader.getByRole('checkbox', { name: 'Completar Tarea revisada' })).toBeChecked();
  await owner.call(path, 204, 'DELETE');
  await expect(button(reader, 'Tarea revisada')).toHaveCount(0);
  await expect(checkbox).toBeEnabled();
  await button(reader, 'Acciones de ' + title).click();
  await reader.getByRole('menuitem', { name: 'Editar tarea' }).click();
  await reader.getByLabel('Título', { exact: true }).fill('Cambio pendiente de guardar');

  // The draft survives a change to an unrelated task, including a background reload.
  const revalidated = reader.waitForResponse(
    (response) => response.url().endsWith('/api/tasks/' + task.id + '/plan') && response.ok(),
  );
  await owner.call('tasks', 201, 'POST', { title: 'Otra tarea', plan: { projectId: id } });
  await revalidated;
  await expect(reader.getByLabel('Título', { exact: true })).toHaveValue(
    'Cambio pendiente de guardar',
  );
  // A second writer changes this very task. The open form must still submit its original version.
  const saved = 'Título publicado por la responsable';
  await owner.call('tasks/' + task.id + '/title', 204, 'PATCH', { title: saved });
  await expect(reader.locator('app-row').getByText(saved, { exact: true })).toBeVisible();
  const conflict = reader.waitForResponse(
    (response) =>
      response.url().endsWith('/api/tasks/' + task.id) && response.request().method() === 'PUT',
  );
  await button(reader, 'Guardar').click();
  assert.equal((await conflict).status(), 409);
  await expect(reader.locator('app-editor').getByRole('alert')).toBeVisible();
  await expect(button(reader, 'Guardar')).toHaveAccessibleDescription(/\S/);
  await expect(reader.getByLabel('Título', { exact: true })).toHaveValue(
    'Cambio pendiente de guardar',
  );
  assert.equal((await guest.call('tasks/' + task.id)).title, saved);

  await button(dialog, 'Dejar en solo lectura a Invitada').click();
  await expect(reader.locator('app-editor')).toHaveCount(0);
  await expect(reader.getByRole('status').filter({ hasText: 'solo lectura' })).toBeVisible();
  const revised = reader.getByRole('checkbox', { name: 'Completar ' + saved });
  await expect(revised).toBeDisabled();
  await expect(button(reader, saved)).toBeVisible();
  await guest.call('tasks/' + task.id + '/title', 403, 'PATCH', { title: 'Sin permiso' });
  await button(dialog, 'Permitir editar a Invitada').click();
  await expect(revised).toBeEnabled();
  await button(reader, 'Cerrar panel').click();
  await button(reader, 'Acciones de ' + saved).click();
  await reader.getByRole('menuitem', { name: 'Editar tarea' }).click();
  await expect(reader.getByLabel('Título', { exact: true })).toHaveValue(saved);

  admin.once('dialog', (event) => event.accept());
  await button(dialog, 'Retirar acceso a Invitada').click();
  await expect(button(dialog, 'Retirar acceso a Invitada')).toHaveCount(0);
  await expect(dialog.getByText('Responsable (tú)', { exact: false })).toBeVisible();
  await expect(reader.locator('app-editor')).toHaveCount(0);
  await guest.call('tasks/' + task.id + '/title', 404, 'PATCH', { title: 'Tardía' });
  assert.ok(received.includes('access') && received.includes('tasks'));
  await expect(reader.locator('aside')).toHaveCount(0);
  await expect(button(reader, saved)).toHaveCount(0);
  assert.deepEqual((await guest.call('tasks/page')).items, []);
  assert.deepEqual((await guest.call('activity')).items, []);
  assert.equal((await owner.call('tasks/' + task.id)).title, saved);
  assert.deepEqual(errors, []);
});
