import { expect } from '@playwright/test';
import { test } from './live';

test('proyectos, etiquetas, tareas e historial · API real', async ({ page, account }) => {
  const task = 'Revisar formularios';
  const project = 'Aprender Angular';
  const nav = (name: string) => page.getByRole('link', { name, exact: true }).click();
  const modal = page.getByRole('dialog');
  await account.signIn(page);
  await nav('Proyectos');
  await page.getByRole('button', { name: 'Nuevo proyecto', exact: true }).click();
  await modal.getByLabel('Nombre del proyecto').fill(project);
  await modal.getByRole('button', { name: 'Libro' }).click();
  await modal.getByRole('button', { name: 'Crear proyecto' }).click();
  const open = page.getByRole('link', { name: 'Ver tareas de ' + project });
  await open.click();
  await expect(page).toHaveURL(/\/tareas\?projectId=/);
  const projectId = new URL(page.url()).searchParams.get('projectId');
  expect(projectId).toBeTruthy();
  await expect(page.getByRole('combobox', { name: 'Filtrar por proyecto' })).toHaveValue(
    projectId!,
  );
  await page.getByRole('button', { name: /Nueva tarea/ }).click();
  const editor = page.locator('app-editor');
  await editor.getByLabel('Título', { exact: true }).fill(task);
  await expect(editor.getByRole('combobox', { name: 'Proyecto', exact: true })).toHaveValue(
    projectId!,
  );
  await editor.getByLabel('Etiquetas separadas por comas').fill('Curso');
  await editor.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(page.getByRole('button', { name: task, exact: true })).toBeVisible();

  await nav('Etiquetas');
  await page.getByRole('button', { name: 'Editar Curso' }).click();
  await modal.getByLabel('Nombre de la etiqueta').fill('Estudio');
  await modal.getByRole('button', { name: 'Azul' }).click();
  await modal.getByRole('button', { name: 'Guardar cambios' }).click();
  await page.getByRole('link', { name: '#Estudio' }).click();
  await page.getByRole('button', { name: task, exact: true }).click();
  await expect(page.locator('app-detail')).toContainText('#Estudio');
  await page.getByRole('button', { name: 'Cerrar panel' }).click();

  await nav('Proyectos');
  await expect(page.getByText('0 de 1 completadas')).toBeVisible();
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Archivar ' + project }).click();
  await page.getByRole('button', { name: /Archivados/ }).click();
  await page.getByRole('link', { name: 'Historial de ' + project }).click();
  await expect(page.getByText(/archivó el proyecto/)).toBeVisible();
  await expect(page.getByText(task).first()).toBeVisible();
  await nav('Proyectos');
  await page.getByRole('button', { name: /Archivados/ }).click();
  await open.click();
  await expect(page.getByRole('button', { name: task, exact: true })).toBeVisible();
});
