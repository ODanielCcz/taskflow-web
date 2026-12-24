import { expect, test } from '@playwright/test';
import { loginDemo, mockWorkspace } from './workspace';

test('reintenta solo las sesiones sin perder el nombre que se está editando', async ({ page }) => {
  await mockWorkspace(page, []);
  let requests = 0;
  let settings = 0;
  await page.route('**/api/users/me/settings', (route) => {
    settings++;
    return route.fulfill({ json: { email: 'ana@example.org', role: 'USER', verified: true } });
  });
  await page.route('**/api/users/me/sessions', (route) => {
    requests++;
    if (requests === 1) return route.fulfill({ status: 503 });
    return route.fulfill({ json: [{ id: 'a', expiresAt: '2028-03-15T17:00:00Z' }] });
  });
  await page.route('**/api/users/me/sessions/a', (route) => {
    expect(route.request().method()).toBe('DELETE');
    return route.fulfill({ status: 204 });
  });
  await loginDemo(page);
  await page.getByRole('link', { name: 'Cuenta', exact: true }).click();
  const name = page.getByLabel('Nombre', { exact: true });
  await name.fill('Mi borrador');
  await page.getByRole('button', { name: 'Reintentar carga de sesiones' }).click();
  const revoke = page.getByRole('button', { name: 'Revocar', exact: true });
  await expect(revoke).toBeVisible();
  expect(requests).toBe(2);
  expect(settings).toBe(1);
  await expect(name).toHaveValue('Mi borrador');
  await revoke.click();
  await expect(page.getByText('No hay sesiones activas.')).toBeVisible();
});

test('valida la nueva contraseña antes de enviar el registro y acepta caracteres Unicode', async ({
  page,
}) => {
  let attempts = 0;
  await page.route('**/api/auth/register', (route) => {
    attempts++;
    return route.fulfill({ status: 201, json: { id: '1' } });
  });
  await page.goto('/registro');
  await page.getByLabel('Nombre').fill('Ana');
  await page.getByLabel('Correo electrónico').fill('ana@example.org');
  const password = page.locator('#clave');
  await password.fill('💬'.repeat(14));
  const submit = page.getByRole('button', { name: 'Crear cuenta' });
  await submit.click();
  await expect(page.getByRole('alert')).toHaveText('Usa entre 15 y 128 caracteres.');
  expect(attempts).toBe(0);
  await password.fill('💬'.repeat(15));
  await submit.click();
  await expect(page).toHaveURL(/login$/);
  expect(attempts).toBe(1);
});
