import { expect, test, type Page } from '@playwright/test';
import { loginDemo, mockWorkspace } from './workspace';

test.use({ viewport: { width: 320, height: 640 } });

async function expectReflow(page: Page) {
  for (const area of await page.locator('html, main, form, app-offline-panel section').all()) {
    const overflow = await area.evaluate((node) => node.scrollWidth - node.clientWidth);
    expect(overflow, await area.evaluate((node) => node.tagName)).toBeLessThanOrEqual(1);
  }
}

async function account(page: Page) {
  await mockWorkspace(page, []);
  await page.route('**/api/auth/refresh', (route) =>
    route.fulfill({ json: { accessToken: 'test' } }),
  );
  await page.route('**/api/users/me/settings', (route) =>
    route.fulfill({
      json: { email: 'direccion-muy-larga-del-perfil@example.org', role: 'USER', verified: true },
    }),
  );
  await page.route('**/api/users/me/sessions', (route) =>
    route.fulfill({
      json: [
        { id: 'a', expiresAt: '2028-05-01T12:00:00Z' },
        { id: 'b', expiresAt: '2028-05-03T12:00:00Z' },
      ],
    }),
  );
  await page.route('**/api/users/me/sessions/*', (route) => route.fulfill({ status: 204 }));
  await loginDemo(page);
  await expect(page).toHaveURL(/\/hoy$/, { timeout: 12000 });
  await page.goto('/cuenta');
  await page.locator('#confirm-name').waitFor();
}

test('registro asocia la ayuda, señala cada error y enfoca el primer campo inválido', async ({
  page,
}) => {
  await page.goto('/registro');
  const password = page.locator('#clave');
  await password.waitFor();
  await expect(password).toHaveAccessibleDescription('Usa entre 15 y 128 caracteres.');
  const submit = page.getByRole('button', { name: 'Crear cuenta' });
  await page.getByLabel('Nombre', { exact: true }).fill('  ');
  await page.getByLabel('Correo electrónico').fill('ana');
  await submit.press('Enter');
  const name = page.getByLabel('Nombre', { exact: true });
  await expect(name).toBeFocused();
  await expect(name).toHaveAccessibleDescription(/Escribe tu nombre/);
  await name.fill('Ana');
  await submit.press('Enter');
  const email = page.getByLabel('Correo electrónico');
  await expect(email).toBeFocused();
  await expect(email).toHaveAccessibleDescription(/correo electrónico válido/);
  await email.fill('ana@example.org');
  await submit.press('Enter');
  await expect(password).toBeFocused();
  await expect(password).toHaveAttribute('aria-invalid', 'true');
  await password.fill('contraseña con espacios');
  await password.press('Tab');
  await page.keyboard.press('Space');
  await expect(password).toHaveAttribute('type', 'text');
  await expect(page.getByRole('button', { name: 'Ocultar contraseña' })).toBeFocused();
  await expectReflow(page);
});

test('recuperación y verificación explican cómo corregir el código sin enviarlo vacío', async ({
  page,
}) => {
  for (const path of ['/restablecer', '/verificar']) {
    await page.goto(path);
    const code = page.getByLabel('Código recibido por correo');
    await code.fill('   ');
    await page.locator('button[type=submit]').press('Enter');
    await expect(code).toBeFocused();
    await expect(code).toHaveAccessibleDescription(/código recibido por correo/);
    await expectReflow(page);
  }
});

test('la cuenta conserva el contexto al cambiar la contraseña, editar preferencias y revocar sesiones', async ({
  page,
}) => {
  await account(page);
  await page.locator('summary').filter({ hasText: 'Preferencias' }).press('Enter');
  await expect(page.getByRole('combobox', { name: 'Zona horaria' })).toHaveAccessibleDescription(
    /cuándo cambia Hoy/,
  );
  await expect(page.getByLabel('Por correo electrónico')).toHaveAccessibleDescription(
    /dirección verificada/,
  );
  await page.route('**/api/users/me/preferences', (route) => route.fulfill({ status: 503 }));
  const save = page.getByRole('button', { name: 'Guardar preferencias' });
  await save.press('Enter');
  await expect(page.getByText(/No se pudieron guardar las preferencias/)).toBeVisible();
  await expect(save).toBeFocused();
  await page.locator('summary').filter({ hasText: 'Cambiar contraseña' }).press('Enter');
  await page.getByRole('button', { name: 'Actualizar contraseña' }).press('Enter');
  await expect(page.locator('#current')).toBeFocused();
  await expect(page.locator('#replacement')).toHaveAccessibleDescription(/15 y 128 caracteres/);
  await expectReflow(page);
  const revoke = page.getByRole('button', { name: /^Revocar/ });
  await expect(revoke).toHaveCount(2);
  await expect(revoke.first()).toHaveAccessibleDescription(/Expira/);
  await revoke.first().press('Enter');
  await expect(revoke).toHaveCount(1);
  await expect(revoke.first()).toBeFocused();
  await revoke.first().press('Enter');
  await expect(page.getByRole('heading', { name: 'Sesiones' })).toBeFocused();
  await expect(page.getByText('No hay sesiones activas.')).toBeVisible();
});

test('la captura integrada permite guardar, descartar y cerrar con Escape desde el teclado', async ({
  page,
  context,
}) => {
  await account(page);
  await context.setOffline(true);
  const toggle = page.locator('app-offline-panel summary');
  await toggle.press('Enter');
  const title = page.getByLabel('Nuevo borrador');
  await title.fill('a'.repeat(148));
  await page.getByRole('button', { name: 'Guardar sin conexión' }).press('Enter');
  await expect(title).toBeFocused();
  await expectReflow(page);
  await page.getByRole('button', { name: /^Descartar / }).press('Enter');
  await expect(title).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(toggle).toBeFocused();
  await expect(title).toBeHidden();
});

test('la página sin conexión ofrece errores asociados y mantiene el foco tras descartar', async ({
  page,
}) => {
  await account(page);
  await page.route('**/inicio', (route) => route.abort());
  await page.goto('/offline.html');
  const title = page.getByLabel('Nuevo borrador');
  await title.fill('   ');
  await title.press('Enter');
  await expect(title).toHaveAccessibleDescription(/entre 1 y 150/);
  await title.fill('a'.repeat(150));
  await title.press('Enter');
  await expectReflow(page);
  await page.getByRole('button', { name: /^Descartar / }).press('Enter');
  await expect(title).toBeFocused();
  await expect(page.getByText('No hay borradores.')).toBeVisible();
});
